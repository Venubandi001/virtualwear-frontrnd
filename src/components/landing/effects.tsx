import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { animate, motion, useInView } from "framer-motion";

/**
 * Cinematic primitives for the launch experience — mesh gradient fields,
 * particle canvases, scroll reveals, and animated counters. Everything here
 * is inert decorative UI (no engine, camera, or AI involvement).
 *
 * Performance contract: every animation here is transform/opacity only,
 * never filter, layout, or paint properties, and continuous loops are
 * paused when their element is not on screen.
 */

const EASE = [0.22, 1, 0.36, 1] as const;

/** Static multi-layer gradient field + film grain. Lives behind all content.
 *  The blobs are positioned (never animated): blurred layers are
 *  re-rasterized on every transform change, which is the single biggest
 *  landing-page paint cost. A still mesh looks identical in the frame. */
export function MeshBackground({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(120% 90% at 50% -10%, rgba(138,100,0,0.22), transparent 55%)," +
            "radial-gradient(90% 70% at 85% 20%, rgba(255,184,0,0.14), transparent 55%)," +
            "radial-gradient(90% 80% at 8% 85%, rgba(74,54,0,0.28), transparent 55%)," +
            "radial-gradient(70% 60% at 92% 90%, rgba(255,212,0,0.08), transparent 50%)," +
            "#050505",
        }}
      />
      <div className="absolute left-[10%] top-[5%] h-[46rem] w-[46rem] rounded-full bg-royal/[0.16] blur-[130px]" />
      <div className="absolute right-[6%] top-[30%] h-[40rem] w-[40rem] rounded-full bg-electric/[0.12] blur-[130px]" />
      <div className="absolute bottom-[-10%] left-[30%] h-[42rem] w-[42rem] rounded-full bg-royal-deep/[0.22] blur-[140px]" />
      <div className="absolute right-[18%] top-[70%] h-[30rem] w-[30rem] rounded-full bg-gold/[0.06] blur-[110px]" />
      <div className="noise" />
    </div>
  );
}

/** Fixed film-grain overlay (renders above everything, purely decorative). */
export function NoiseOverlay() {
  return <div aria-hidden className="noise" />;
}

type Particle = {
  x: number;
  y: number;
  z: number;
  r: number;
  vx: number;
  vy: number;
  tw: number;
  color: string;
};

/** Lightweight depth particle field on canvas with mouse parallax.
 *  The rAF loop only runs while the canvas is actually inside the
 *  viewport — offscreen it is fully suspended (no CPU burn). */
export function ParticleField({
  className = "",
  quantity = 70,
  colors = ["#ffd400", "#8a6400", "#ffb800", "#ffffff"],
}: {
  className?: string;
  quantity?: number;
  colors?: string[];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    let width = 0;
    let height = 0;
    let raf = 0;
    let running = false;
    let mx = 0;
    let my = 0;
    let particles: Particle[] = [];

    const spawn = () => {
      particles = Array.from({ length: quantity }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        z: 0.3 + Math.random() * 0.7,
        r: 0.4 + Math.random() * 1.6,
        vx: (Math.random() - 0.5) * 0.14,
        vy: -0.04 - Math.random() * 0.16,
        tw: Math.random() * Math.PI * 2,
        color: colors[Math.floor(Math.random() * colors.length)],
      }));
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      spawn();
    };

    const onMouse = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      mx = (event.clientX - rect.left) / rect.width - 0.5;
      my = (event.clientY - rect.top) / rect.height - 0.5;
    };

    const tick = () => {
      if (!running) {
        return;
      }
      raf = requestAnimationFrame(tick);
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.tw += 0.012;
        const parallaxX = mx * 14 * p.z;
        const parallaxY = my * 14 * p.z;
        if (p.y < -6) {
          p.y = height + 6;
        }
        if (p.x < -6) {
          p.x = width + 6;
        }
        if (p.x > width + 6) {
          p.x = -6;
        }
        const alpha = (0.1 + 0.2 * Math.abs(Math.sin(p.tw))) * p.z;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x + parallaxX, p.y + parallaxY, p.r * p.z, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const start = () => {
      if (running) {
        return;
      }
      running = true;
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    resize();
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          resize();
          start();
        } else {
          stop();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(canvas);

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMouse, { passive: true });
    return () => {
      stop();
      observer.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMouse);
    };
  }, [quantity, colors]);

  return <canvas ref={canvasRef} aria-hidden className={`pointer-events-none ${className}`} />;
}

/** Scroll-triggered reveal: fade + rise (transform/opacity only). */
export function Reveal({
  children,
  delay = 0,
  y = 34,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}) {
  const style: CSSProperties = { willChange: "transform, opacity" };
  return (
    <motion.div
      style={style}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-90px" }}
      transition={{ duration: 0.9, delay, ease: EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** Counts from 0 to `value` once scrolled into view (stats, metrics). */
export function AnimatedCounter({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  className = "",
}: {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-60px" });

  useEffect(() => {
    const el = ref.current;
    if (!inView || !el) {
      return;
    }
    const controls = animate(0, value, {
      duration: 1.8,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => {
        el.textContent = `${prefix}${v.toFixed(decimals)}${suffix}`;
      },
    });
    return () => controls.stop();
  }, [inView, value, decimals, prefix, suffix]);

  return (
    <span ref={ref} className={className}>
      {prefix}0{suffix}
    </span>
  );
}
