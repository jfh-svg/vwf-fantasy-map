import { Graphics } from 'pixi.js';
import type { Layer } from '../doc/document';
import { setLandCommand } from '../doc/land';
import { applyShape, brushShape, flat, lassoShape, type Pt } from '../geo/land';
import type { Point, ToolContext, ToolHandler } from './context';

/** Peint la terre (ou creuse la mer) au pinceau rond ou au lasso. Alt inverse le mode. */
export class LandTool implements ToolHandler {
  private preview = new Graphics();
  private ring = new Graphics();
  private cursor: Point | null = null;
  private stroke: { layer: Layer; points: Pt[]; mode: 'add' | 'remove' } | null = null;

  constructor(private ctx: ToolContext) {
    ctx.renderer.tools.addChild(this.preview, this.ring);
    ctx.editor.onChange(() => this.drawRing());
    ctx.viewport.onChange(() => { this.drawRing(); this.drawPreview(); });
  }

  activate(): void {
    this.ctx.viewport.cursorStyle = 'crosshair';
    this.ensureLandLayer();
  }

  deactivate(): void {
    this.stroke = null;
    this.cursor = null;
    this.preview.clear();
    this.drawRing();
  }

  leave(): void {
    this.cursor = null;
    this.drawRing();
  }

  down(p: Point, e: PointerEvent): void {
    const { editor } = this.ctx;
    const layer = this.ensureLandLayer();
    if (!layer) return;
    if (layer.locked || !layer.visible) {
      editor.notify(`Le calque « ${layer.name} » est ${layer.locked ? 'verrouillé' : 'masqué'}.`);
      return;
    }
    const mode = e.altKey ? (editor.land.mode === 'add' ? 'remove' : 'add') : editor.land.mode;
    this.stroke = { layer, points: [p], mode };
    this.drawPreview();
  }

  move(p: Point): void {
    this.cursor = p;
    this.drawRing();
    const s = this.stroke;
    if (!s) return;
    const last = s.points[s.points.length - 1];
    // Pinceau : un point tous les quarts de rayon ; lasso : tous les ~4 pixels d'écran.
    const minDist = this.ctx.editor.land.shape === 'brush' ? this.ctx.editor.land.radius * 0.25 : 4 / this.ctx.viewport.scale;
    if (Math.hypot(p.x - last.x, p.y - last.y) < minDist) return;
    s.points.push(p);
    this.drawPreview();
  }

  up(p: Point): void {
    const s = this.stroke;
    this.stroke = null;
    this.preview.clear();
    if (!s || !s.layer.land) return;
    const { shape, radius } = this.ctx.editor.land;
    if (shape === 'brush') s.points.push(p);
    const area = shape === 'brush' ? brushShape(s.points, radius) : lassoShape(s.points);
    if (!area.length) return;
    const before = s.layer.land.rings;
    const after = applyShape(before, area, s.mode);
    this.ctx.store.execute(setLandCommand(s.mode === 'add' ? 'Ajouter de la terre' : 'Creuser la mer', s.layer.id, before, after));
  }

  /** Bascule sur un calque « Terre & mer » si le calque actif n'en est pas un. */
  private ensureLandLayer(): Layer | null {
    const { editor, store } = this.ctx;
    const active = editor.activeLayer;
    if (active?.kind === 'land') return active;
    const target = [...store.doc.layers].reverse().find((l) => l.kind === 'land' && !l.locked);
    if (!target) {
      editor.notify('Ajoute un calque « Terre & mer » pour dessiner la terre.');
      return null;
    }
    editor.setActiveLayer(target.id);
    editor.notify(`Calque actif : « ${target.name} »`);
    return target;
  }

  private drawPreview(): void {
    const g = this.preview.clear();
    const s = this.stroke;
    if (!s) return;
    const st = s.layer.land?.style;
    const color = s.mode === 'add' ? 0xe6d6b0 : (st?.seaColor ?? '#6f93a3');
    const line = { width: 2 / this.ctx.viewport.scale, color: st?.coastColor ?? '#3b2a18' };
    if (this.ctx.editor.land.shape === 'brush') {
      const shape = brushShape(s.points, this.ctx.editor.land.radius);
      for (const path of shape) g.poly(flat(path));
      g.fill({ color, alpha: 0.85 });
      for (const path of shape) g.poly(flat(path));
      g.stroke(line);
    } else {
      const pts = s.points.flatMap((p) => [p.x, p.y]);
      if (s.points.length >= 3) g.poly(pts).fill({ color, alpha: 0.5 });
      g.poly(pts, false).stroke(line);
    }
  }

  private drawRing(): void {
    const g = this.ring.clear();
    const { editor, viewport } = this.ctx;
    if (editor.tool !== 'land' || editor.land.shape !== 'brush' || !this.cursor) return;
    const w = 1.5 / viewport.scale;
    const { x, y } = this.cursor;
    g.circle(x, y, editor.land.radius).stroke({ width: w * 3, color: 0x000000, alpha: 0.5 });
    g.circle(x, y, editor.land.radius).stroke({ width: w, color: 0xffffff });
  }
}
