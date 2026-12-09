import { Graphics } from 'pixi.js';
import type { Layer } from '../doc/document';
import { maskStore } from '../paint/maskStore';
import { textureDef } from '../paint/textures';
import { ensureLayerOfKind, type Point, type ToolContext, type ToolHandler } from './context';

/** Pinceau à textures (prairie, sable, neige, eaux profondes…). Alt : effacer le temps d'un tracé. */
export class PaintTool implements ToolHandler {
  private ring = new Graphics();
  private cursor: Point | null = null;
  private stroke: { layer: Layer; last: Point; erase: boolean } | null = null;

  constructor(private ctx: ToolContext) {
    ctx.renderer.tools.addChild(this.ring);
    ctx.editor.onChange(() => this.drawRing());
    ctx.viewport.onChange(() => this.drawRing());
  }

  activate(): void {
    this.ctx.viewport.cursorStyle = 'crosshair';
    ensureLayerOfKind(this.ctx, 'land', 'Terre & mer');
  }

  deactivate(): void {
    this.end();
    this.cursor = null;
    this.drawRing();
  }

  leave(): void {
    this.cursor = null;
    this.drawRing();
  }

  down(p: Point, e: PointerEvent): void {
    const layer = ensureLayerOfKind(this.ctx, 'land', 'Terre & mer');
    if (!layer) return;
    const erase = this.ctx.editor.paint.erase !== e.altKey;
    this.stroke = { layer, last: p, erase };
    maskStore.beginStroke();
    this.dab(p);
  }

  move(p: Point): void {
    this.cursor = p;
    this.drawRing();
    const s = this.stroke;
    if (!s) return;
    // Points intermédiaires réguliers, même si la souris va vite.
    const step = Math.max(2, this.ctx.editor.paint.radius * 0.25);
    const dist = Math.hypot(p.x - s.last.x, p.y - s.last.y);
    const n = Math.floor(dist / step);
    for (let i = 1; i <= n; i++) {
      this.dab({ x: s.last.x + ((p.x - s.last.x) * i * step) / dist, y: s.last.y + ((p.y - s.last.y) * i * step) / dist });
    }
    if (n) s.last = { x: s.last.x + ((p.x - s.last.x) * n * step) / dist, y: s.last.y + ((p.y - s.last.y) * n * step) / dist };
  }

  up(): void {
    this.end();
  }

  private dab(p: Point): void {
    const s = this.stroke!;
    const { paint } = this.ctx.editor;
    const { width, height } = this.ctx.store.doc;
    maskStore.dab(s.layer.id, paint.texture, width, height, p.x, p.y, {
      radius: paint.radius, hardness: paint.hardness, strength: paint.strength, erase: s.erase,
    });
  }

  private end(): void {
    const s = this.stroke;
    this.stroke = null;
    if (!s) return;
    const name = textureDef(this.ctx.editor.paint.texture)?.label ?? 'texture';
    const cmd = maskStore.endStroke(s.erase ? `Effacer : ${name}` : `Peindre : ${name}`);
    if (cmd) this.ctx.store.execute(cmd);
  }

  private drawRing(): void {
    const g = this.ring.clear();
    const { editor, viewport } = this.ctx;
    if (editor.tool !== 'paint' || !this.cursor) return;
    const w = 1.5 / viewport.scale;
    const { x, y } = this.cursor;
    const r = editor.paint.radius;
    g.circle(x, y, r).stroke({ width: w * 3, color: 0x000000, alpha: 0.5 });
    g.circle(x, y, r).stroke({ width: w, color: 0xffffff });
    // Cercle intérieur : zone à pleine intensité (dureté).
    if (editor.paint.hardness > 0.05) g.circle(x, y, r * editor.paint.hardness).stroke({ width: w, color: 0xffffff, alpha: 0.5 });
  }
}
