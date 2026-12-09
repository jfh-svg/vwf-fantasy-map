import { Graphics } from 'pixi.js';
import { newId, type Layer, type MapPath } from '../doc/document';
import { addItemsCommand } from '../doc/items';
import { simplify, type P } from '../geo/curve';
import { drawPath } from '../render/pathDraw';
import { ensureLayerOfKind, type Point, type ToolContext, type ToolHandler } from './context';

/**
 * Tracés (rivières, routes, frontières) :
 * clic = ajouter un point, glisser = dessiner à main levée,
 * double-clic ou Entrée = terminer, clic sur le premier point = fermer, Échap = annuler, Retour arrière = retirer un point.
 */
export class PathTool implements ToolHandler {
  private preview = new Graphics();
  private guide = new Graphics();
  private draft: { layer: Layer; points: P[] } | null = null;
  private pressed = false;
  private cursor: Point | null = null;

  constructor(private ctx: ToolContext) {
    ctx.renderer.tools.addChild(this.preview, this.guide);
    ctx.viewport.onChange(() => this.redraw());
    ctx.editor.onChange(() => this.redraw());
  }

  activate(): void {
    this.ctx.viewport.cursorStyle = 'crosshair';
    ensureLayerOfKind(this.ctx, 'paths', 'Tracés');
  }

  deactivate(): void {
    this.finish(false);
  }

  leave(): void {
    this.cursor = null;
    this.redraw();
  }

  down(p: Point): void {
    this.pressed = true;
    const q = { x: Math.round(p.x), y: Math.round(p.y) };
    if (!this.draft) {
      const layer = ensureLayerOfKind(this.ctx, 'paths', 'Tracés');
      if (!layer) return;
      this.draft = { layer, points: [q] };
    } else {
      const pts = this.draft.points;
      const near = (a: P) => Math.hypot(a.x - q.x, a.y - q.y) * this.ctx.viewport.scale < 10;
      if (pts.length >= 3 && near(pts[0])) {
        this.finish(true);
        return;
      }
      if (!near(pts[pts.length - 1])) pts.push(q);
    }
    this.redraw();
  }

  move(p: Point): void {
    this.cursor = p;
    const d = this.draft;
    if (d && this.pressed) {
      // Main levée : un point tous les ~6 pixels d'écran.
      const last = d.points[d.points.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) * this.ctx.viewport.scale > 6) d.points.push({ x: Math.round(p.x), y: Math.round(p.y) });
    }
    this.redraw();
  }

  up(): void {
    this.pressed = false;
  }

  dblclick(): void {
    this.finish(false);
  }

  key(e: KeyboardEvent): boolean {
    if (!this.draft) return false;
    if (e.key === 'Enter') { this.finish(false); return true; }
    if (e.key === 'Escape') { this.cancel(); return true; }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      this.draft.points.pop();
      if (!this.draft.points.length) this.cancel();
      this.redraw();
      return true;
    }
    return false;
  }

  private cancel(): void {
    this.draft = null;
    this.redraw();
  }

  private finish(closed: boolean): void {
    const d = this.draft;
    this.draft = null;
    this.redraw();
    if (!d || d.points.length < 2) return;
    // Allège les tracés à main levée (les points posés au clic sont conservés s'ils comptent).
    const points = simplify(d.points, 1.5 / this.ctx.viewport.scale);
    const path: MapPath = { id: newId(), points, closed: closed && points.length >= 3, style: structuredClone(this.ctx.editor.pathStyle) };
    this.ctx.store.execute(addItemsCommand(d.layer.id, 'paths', [path], 'Ajouter un tracé'));
  }

  private redraw(): void {
    this.preview.clear();
    const g = this.guide.clear();
    const d = this.draft;
    const scale = this.ctx.viewport.scale;
    if (!d) return;
    drawPath(this.preview, { points: d.points, closed: false, style: this.ctx.editor.pathStyle });
    // Segment élastique jusqu'au curseur + points posés.
    const last = d.points[d.points.length - 1];
    if (this.cursor && !this.pressed) {
      g.moveTo(last.x, last.y).lineTo(this.cursor.x, this.cursor.y).stroke({ width: 1.5 / scale, color: 0x000000, alpha: 0.6 });
    }
    const r = 4 / scale;
    for (const q of d.points) g.circle(q.x, q.y, r);
    g.fill({ color: 0xffffff });
    if (d.points.length >= 3) g.circle(d.points[0].x, d.points[0].y, 9 / scale).stroke({ width: 1.5 / scale, color: 0xf0c27a });
  }
}
