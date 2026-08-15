import type { ImageQualityConfig } from "../config/imageQuality";

const VERTEX_SOURCE = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const MEAN_FRAGMENT_SOURCE = `#version 300 es
precision highp float;
uniform sampler2D uTex;
out vec4 fragColor;
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  float sum = 0.0;
  for (int y = 0; y < 16; y++) {
    for (int x = 0; x < 16; x++) {
      vec2 uv = (vec2(float(x), float(y)) + 0.5) / 16.0;
      sum += luma(texture(uTex, uv).rgb);
    }
  }
  fragColor = vec4(vec3(sum / 256.0), 1.0);
}`;

const GAIN_FRAGMENT_SOURCE = `#version 300 es
precision highp float;
uniform sampler2D uMean;
uniform sampler2D uPrevGain;
uniform float uTarget;
uniform float uSpeed;
uniform float uAuto;
out vec4 fragColor;
void main() {
  float luma = texture(uMean, vec2(0.5)).r;
  float prev = texture(uPrevGain, vec2(0.5)).r;
  float updated = clamp(prev * pow(uTarget / max(luma, 0.001), uSpeed), 0.5, 3.0);
  fragColor = vec4(vec3(mix(1.0, updated, uAuto)), 1.0);
}`;

const MAIN_FRAGMENT_SOURCE = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uMean;
uniform sampler2D uGain;
uniform vec2 uTexel;
uniform float uBrightness;
uniform float uContrast;
uniform float uSharpen;
uniform float uDenoise;
out vec4 fragColor;
vec3 fetch(vec2 uv) { return texture(uTex, uv).rgb; }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec2 uv = gl_FragCoord.xy * uTexel;
  vec3 center = fetch(uv);
  vec3 up = fetch(uv + vec2(0.0, uTexel.y));
  vec3 down = fetch(uv - vec2(0.0, uTexel.y));
  vec3 left = fetch(uv - vec2(uTexel.x, 0.0));
  vec3 right = fetch(uv + vec2(uTexel.x, 0.0));
  float lc = luma(center);
  float lu = luma(up);
  float ld = luma(down);
  float ll = luma(left);
  float lr = luma(right);
  float edge = max(max(abs(lu - lc), abs(ld - lc)), max(abs(ll - lc), abs(lr - lc)));

  vec3 mean = (up + down + left + right) * 0.25;
  float denoiseWeight = uDenoise * (1.0 - smoothstep(0.02, 0.12, edge));
  vec3 color = mix(center, mean, denoiseWeight);

  float detail = (lc - (lu + ld + ll + lr) * 0.25) * uSharpen;
  float gate = smoothstep(0.03, 0.1, edge) * (1.0 - smoothstep(0.22, 0.45, edge));
  color += vec3(detail * gate);

  float pivot = texture(uMean, vec2(0.5)).r;
  float gain = texture(uGain, vec2(0.5)).r;
  color *= gain;
  color *= uBrightness;
  color = (color - vec3(pivot)) * uContrast + vec3(pivot);

  fragColor = vec4(clamp(color, vec3(0.0), vec3(1.0)), 1.0);
}`;

/**
 * GPU-only post-processing pass (auto exposure, brightness, adaptive
 * contrast, luma-gated sharpening, edge-preserving denoise). The whole
 * pipeline runs on the GPU with zero CPU-GPU syncs: scene luminance is
 * reduced to a 1x1 texture by sparse sampling, the exposure gain is updated
 * in a 1x1 ping-pong pair, and the main pass samples both textures directly.
 * The painted 2D canvas is the source; the enhanced frame is drawn back once.
 */
export class CameraQualityPass {
  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private mainProgram: WebGLProgram | null = null;
  private meanProgram: WebGLProgram | null = null;
  private gainProgram: WebGLProgram | null = null;
  private mainUniforms: {
    tex: WebGLUniformLocation | null;
    mean: WebGLUniformLocation | null;
    gain: WebGLUniformLocation | null;
    texel: WebGLUniformLocation | null;
    brightness: WebGLUniformLocation | null;
    contrast: WebGLUniformLocation | null;
    sharpen: WebGLUniformLocation | null;
    denoise: WebGLUniformLocation | null;
  } | null = null;
  private meanUniforms: { tex: WebGLUniformLocation | null } | null = null;
  private gainUniforms: {
    mean: WebGLUniformLocation | null;
    prevGain: WebGLUniformLocation | null;
    target: WebGLUniformLocation | null;
    speed: WebGLUniformLocation | null;
    auto: WebGLUniformLocation | null;
  } | null = null;
  private attribLocations: { main: number; mean: number; gain: number } | null = null;
  private quadBuffer: WebGLBuffer | null = null;
  private sourceTexture: WebGLTexture | null = null;
  private meanFramebuffer: WebGLFramebuffer | null = null;
  private meanTexture: WebGLTexture | null = null;
  private gainFramebuffer: WebGLFramebuffer | null = null;
  private gainA: WebGLTexture | null = null;
  private gainB: WebGLTexture | null = null;
  private readGain: WebGLTexture | null = null;
  private writeGain: WebGLTexture | null = null;
  private width = 0;
  private height = 0;
  private failed = false;

  apply(
    source: HTMLCanvasElement,
    width: number,
    height: number,
    config: ImageQualityConfig,
  ): HTMLCanvasElement | null {
    // Never create textures/framebuffers with zero dimensions: a transient
    // 0x0 canvas would produce an incomplete framebuffer ("Attachment has
    // zero size") and GL_INVALID_FRAMEBUFFER_OPERATION on every draw.
    if (width <= 0 || height <= 0 || source.width <= 0 || source.height <= 0) {
      return null;
    }
    if (this.failed) {
      return null;
    }
    if (!this.gl && !this.init()) {
      this.failed = true;
      console.warn("[quality] WebGL2 post pass unavailable — using raw frame");
      return null;
    }
    const gl = this.gl as WebGL2RenderingContext;
    const mainProgram = this.mainProgram as WebGLProgram;
    const meanProgram = this.meanProgram as WebGLProgram;
    const gainProgram = this.gainProgram as WebGLProgram;
    const mainUniforms = this.mainUniforms as NonNullable<typeof this.mainUniforms>;
    const meanUniforms = this.meanUniforms as NonNullable<typeof this.meanUniforms>;
    const gainUniforms = this.gainUniforms as NonNullable<typeof this.gainUniforms>;
    const attribs = this.attribLocations as NonNullable<typeof this.attribLocations>;

    if (width !== this.width || height !== this.height) {
      this.width = width;
      this.height = height;
      if (!this.canvas) {
        this.canvas = document.createElement("canvas");
      }
      this.canvas.width = Math.max(1, width);
      this.canvas.height = Math.max(1, height);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
    // Canvas pixels run top-down; without this the first canvas row lands at
    // texture t=0, which the fullscreen quad samples at the bottom — the
    // whole frame would render upside down (180° rotated).
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.meanFramebuffer);
    gl.viewport(0, 0, 1, 1);
    gl.useProgram(meanProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
    gl.uniform1i(meanUniforms.tex, 0);
    this.drawQuad(attribs.mean);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.gainFramebuffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.writeGain,
      0,
    );
    gl.viewport(0, 0, 1, 1);
    gl.useProgram(gainProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.meanTexture);
    gl.uniform1i(gainUniforms.mean, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.readGain);
    gl.uniform1i(gainUniforms.prevGain, 1);
    gl.uniform1f(gainUniforms.target, config.exposureTarget);
    gl.uniform1f(gainUniforms.speed, config.exposureSpeed);
    gl.uniform1f(gainUniforms.auto, config.autoExposure ? 1 : 0);
    this.drawQuad(attribs.gain);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(mainProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
    gl.uniform1i(mainUniforms.tex, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.meanTexture);
    gl.uniform1i(mainUniforms.mean, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.writeGain);
    gl.uniform1i(mainUniforms.gain, 2);
    gl.uniform2f(mainUniforms.texel, 1 / Math.max(1, width), 1 / Math.max(1, height));
    gl.uniform1f(mainUniforms.brightness, config.brightness ? config.brightnessLevel : 1);
    gl.uniform1f(mainUniforms.contrast, config.contrast ? config.contrastLevel : 1);
    gl.uniform1f(mainUniforms.sharpen, config.sharpening ? config.sharpeningAmount : 0);
    gl.uniform1f(mainUniforms.denoise, config.noiseReduction ? config.noiseReductionAmount : 0);
    this.drawQuad(attribs.main);

    const swap = this.readGain;
    this.readGain = this.writeGain;
    this.writeGain = swap;

    return this.canvas;
  }

  dispose(): void {
    if (!this.gl) {
      return;
    }
    const gl = this.gl;
    gl.deleteBuffer(this.quadBuffer);
    gl.deleteTexture(this.sourceTexture);
    gl.deleteTexture(this.meanTexture);
    gl.deleteTexture(this.gainA);
    gl.deleteTexture(this.gainB);
    gl.deleteFramebuffer(this.meanFramebuffer);
    gl.deleteFramebuffer(this.gainFramebuffer);
    for (const program of [this.mainProgram, this.meanProgram, this.gainProgram]) {
      if (program) {
        gl.deleteProgram(program);
      }
    }
    this.gl = null;
    this.canvas = null;
    this.mainProgram = null;
    this.meanProgram = null;
    this.gainProgram = null;
    this.mainUniforms = null;
    this.meanUniforms = null;
    this.gainUniforms = null;
    this.attribLocations = null;
    this.quadBuffer = null;
    this.sourceTexture = null;
    this.meanFramebuffer = null;
    this.meanTexture = null;
    this.gainFramebuffer = null;
    this.gainA = null;
    this.gainB = null;
    this.readGain = null;
    this.writeGain = null;
  }

  private init(): boolean {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      depth: false,
      stencil: false,
      antialias: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      powerPreference: "default",
    });
    if (!gl) {
      return false;
    }

    this.mainProgram = this.compileProgram(gl, MAIN_FRAGMENT_SOURCE);
    this.meanProgram = this.compileProgram(gl, MEAN_FRAGMENT_SOURCE);
    this.gainProgram = this.compileProgram(gl, GAIN_FRAGMENT_SOURCE);
    if (!this.mainProgram || !this.meanProgram || !this.gainProgram) {
      return false;
    }

    this.mainUniforms = {
      tex: gl.getUniformLocation(this.mainProgram, "uTex"),
      mean: gl.getUniformLocation(this.mainProgram, "uMean"),
      gain: gl.getUniformLocation(this.mainProgram, "uGain"),
      texel: gl.getUniformLocation(this.mainProgram, "uTexel"),
      brightness: gl.getUniformLocation(this.mainProgram, "uBrightness"),
      contrast: gl.getUniformLocation(this.mainProgram, "uContrast"),
      sharpen: gl.getUniformLocation(this.mainProgram, "uSharpen"),
      denoise: gl.getUniformLocation(this.mainProgram, "uDenoise"),
    };
    this.meanUniforms = { tex: gl.getUniformLocation(this.meanProgram, "uTex") };
    this.gainUniforms = {
      mean: gl.getUniformLocation(this.gainProgram, "uMean"),
      prevGain: gl.getUniformLocation(this.gainProgram, "uPrevGain"),
      target: gl.getUniformLocation(this.gainProgram, "uTarget"),
      speed: gl.getUniformLocation(this.gainProgram, "uSpeed"),
      auto: gl.getUniformLocation(this.gainProgram, "uAuto"),
    };
    this.attribLocations = {
      main: gl.getAttribLocation(this.mainProgram, "aPos"),
      mean: gl.getAttribLocation(this.meanProgram, "aPos"),
      gain: gl.getAttribLocation(this.gainProgram, "aPos"),
    };

    const quadBuffer = gl.createBuffer();
    if (!quadBuffer) {
      return false;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.quadBuffer = quadBuffer;

    this.sourceTexture = this.createTexture(gl, 1, 1);
    this.meanTexture = this.createTexture(gl, 1, 1);
    this.gainA = this.createTexture(gl, 1, 1);
    this.gainB = this.createTexture(gl, 1, 1);
    if (!this.sourceTexture || !this.meanTexture || !this.gainA || !this.gainB) {
      return false;
    }

    this.meanFramebuffer = this.createFramebuffer(gl, this.meanTexture);
    this.gainFramebuffer = this.createFramebuffer(gl, null);
    if (!this.meanFramebuffer || !this.gainFramebuffer) {
      return false;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.gainFramebuffer);
    gl.clearColor(1, 1, 1, 1);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.gainA, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.gainB, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.readGain = this.gainA;
    this.writeGain = this.gainB;

    this.gl = gl;
    this.canvas = canvas;
    return true;
  }

  private drawQuad(attribLocation: number): void {
    const gl = this.gl as WebGL2RenderingContext;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(attribLocation);
    gl.vertexAttribPointer(attribLocation, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private compileProgram(gl: WebGL2RenderingContext, fragmentSource: string): WebGLProgram | null {
    const vertex = gl.createShader(gl.VERTEX_SHADER);
    const fragment = gl.createShader(gl.FRAGMENT_SHADER);
    if (!vertex || !fragment) {
      return null;
    }
    gl.shaderSource(vertex, VERTEX_SOURCE);
    gl.compileShader(vertex);
    gl.shaderSource(fragment, fragmentSource);
    gl.compileShader(fragment);
    if (!gl.getShaderParameter(vertex, gl.COMPILE_STATUS)) {
      console.warn("[quality] vertex shader compile failed:", gl.getShaderInfoLog(vertex));
      return null;
    }
    if (!gl.getShaderParameter(fragment, gl.COMPILE_STATUS)) {
      console.warn("[quality] fragment shader compile failed:", gl.getShaderInfoLog(fragment));
      return null;
    }
    const program = gl.createProgram();
    if (!program) {
      return null;
    }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn("[quality] program link failed:", gl.getProgramInfoLog(program));
      return null;
    }
    return program;
  }

  private createTexture(gl: WebGL2RenderingContext, width: number, height: number): WebGLTexture | null {
    const texture = gl.createTexture();
    if (!texture) {
      return null;
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private createFramebuffer(gl: WebGL2RenderingContext, texture: WebGLTexture | null): WebGLFramebuffer | null {
    const framebuffer = gl.createFramebuffer();
    if (!framebuffer) {
      return null;
    }
    if (texture) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        return null;
      }
    }
    return framebuffer;
  }
}
