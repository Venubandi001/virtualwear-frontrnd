import type { CategoryRenderer, RendererConfig, RenderView } from "../types";

export class PlaceholderRenderer implements CategoryRenderer {
  readonly id: string;
  readonly label: string;
  readonly emoji: string;

  constructor(id: string, label: string, emoji: string) {
    this.id = id;
    this.label = label;
    this.emoji = emoji;
  }

  setConfig(_config: RendererConfig): void {}

  draw(_ctx: CanvasRenderingContext2D, _view: RenderView): void {}
}
