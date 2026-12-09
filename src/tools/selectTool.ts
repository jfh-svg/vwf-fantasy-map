import { Graphics } from 'pixi.js';
import type { Layer, MapPath } from '../doc/document';
import { findItem, ITEM_KINDS, listOf, movedProps, pick, updateItemsCommand, type Item, type ItemChange } from '../doc/items';
import { batchCommand } from '../doc/store';
import type { SelectionItem } from '../editor';
import { distToSegment } from '../geo/curve';
import { pathSamples } from '../render/pathDraw';
import type { Point, ToolContext, ToolHandler } from './context';
import { ItemGeometry } from './itemGeom';
import { editLabel } from './textTool';

const key = (i: SelectionItem) => `${i.layerId}/${i.id}`;

/**
 * Sélection :
 * - clic sur un élément : le sélectionne (et le déplace en glissant) ;
 * - Ctrl/Maj + clic : ajoute ou retire de la sélection ;
 * - glisser dans le vide, ou Ctrl + glisser n'importe où : rectangle de sélection ;
 * - tracé sélectionné seul : ses points se déplacent, double-clic pour en ajouter, Alt+clic pour en retirer ;
 * - double-clic sur un texte : le modifier.
 */
export class SelectTool implements ToolHandler {
  private outline = new Graphics();
  private marqueeGfx = new Graphics();
  private geom: ItemGeometry;
  private drag: { start: Point; origin: { layer: Layer; item: Item; snapshot: Item }[]; moved: boolean } | null = null;
  private marquee: { start: Point; end: Point; base: SelectionItem[]; hit: SelectionItem | null; moved: boolean } | null = null;
  private handleDrag: { layer: Layer; path: MapPath; index: number; before: MapPath['points']; moved: boolean } | null = null;

  constructor(private ctx: ToolContext) {
    this.geom = new ItemGeometry(ctx);
    ctx.renderer.tools.addChild(this.outline, this.marqueeGfx);
    const redraw = () => this.drawOutline();
    ctx.store.subscribe(redraw);
    ctx.editor.onChange(redraw);
    ctx.viewport.onChange(() => { redraw(); this.drawMarquee(); });
    ctx.library.onTextures(redraw);
  }

  activate(): void { this.ctx.viewport.cursorStyle = 'default'; }
  deactivate(): void { this.up(); }
  leave(): void {}

  down(p: Point, e: PointerEvent): void {
    const { editor } = this.ctx;
    const ctrl = e.ctrlKey || e.metaKey;

    // Points d'un tracé sélectionné seul.
    const handle = this.handleAt(p);
    if (handle) {
      const { layer, path, index } = handle;
      if (e.altKey) {
        if (path.points.length > 2) {
          const after = path.points.filter((_, i) => i !== index);
          this.ctx.store.execute(updateItemsCommand('Retirer un point', layer.id, [{ id: path.id, before: { points: path.points }, after: { points: after } }]));
        }
        return;
      }
      this.handleDrag = { layer, path, index, before: structuredClone(path.points), moved: false };
      return;
    }

    const additive = ctrl || e.shiftKey;
    const hit = this.geom.hitTest(p);
    const hitItem = hit && { layerId: hit.layer.id, id: hit.item.id };

    // Rectangle : départ dans le vide, ou Ctrl enfoncé (un Ctrl+clic sans glisser bascule l'élément).
    if (!hit || ctrl) {
      this.marquee = { start: p, end: p, base: additive ? editor.selection : [], hit: hitItem, moved: false };
      return;
    }
    if (e.shiftKey) {
      this.toggle(hitItem!);
      return;
    }
    if (!editor.isSelected(hit.layer.id, hit.item.id)) editor.setSelection([hitItem!]);
    editor.setActiveLayer(hit.layer.id);
    this.startDrag(p);
  }

  move(p: Point): void {
    const scale = this.ctx.viewport.scale;
    const h = this.handleDrag;
    if (h) {
      h.moved = true;
      this.ctx.store.preview(() => { h.path.points[h.index] = { x: Math.round(p.x), y: Math.round(p.y) }; });
      return;
    }
    const m = this.marquee;
    if (m) {
      m.end = p;
      if (!m.moved && Math.hypot(p.x - m.start.x, p.y - m.start.y) * scale < 4) return;
      m.moved = true;
      this.ctx.editor.setSelection(this.union(m.base, this.itemsInRect(m.start, m.end)));
      this.drawMarquee();
      return;
    }
    const d = this.drag;
    if (!d) return;
    const dx = p.x - d.start.x, dy = p.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) * scale < 3) return; // petit seuil anti-tremblement
    d.moved = true;
    this.ctx.store.preview(() => {
      for (const o of d.origin) Object.assign(o.item, movedProps(o.snapshot, Math.round(dx), Math.round(dy)));
    });
  }

  up(): void {
    const h = this.handleDrag;
    if (h) {
      this.handleDrag = null;
      if (!h.moved) return;
      const after = structuredClone(h.path.points);
      h.path.points = h.before;
      this.ctx.store.execute(updateItemsCommand('Déplacer un point', h.layer.id, [{ id: h.path.id, before: { points: h.before }, after: { points: after } }]));
      return;
    }
    const m = this.marquee;
    if (m) {
      this.marquee = null;
      this.drawMarquee();
      if (!m.moved) {
        if (m.hit) this.toggle(m.hit); // Ctrl+clic sur un élément
        else if (!m.base.length) this.ctx.editor.setSelection([]); // clic dans le vide
      }
      return;
    }
    const d = this.drag;
    this.drag = null;
    if (!d || !d.moved) return;
    // Remet l'état d'origine : la commande ré-applique l'état final.
    const byLayer = new Map<string, ItemChange[]>();
    for (const o of d.origin) {
      const keys = Object.keys(movedProps(o.snapshot, 0, 0));
      const change = { id: o.item.id, before: pick(o.snapshot, keys), after: pick(o.item, keys) };
      Object.assign(o.item, change.before);
      if (!byLayer.has(o.layer.id)) byLayer.set(o.layer.id, []);
      byLayer.get(o.layer.id)!.push(change);
    }
    const n = d.origin.length;
    const cmds = [...byLayer].map(([layerId, changes]) => updateItemsCommand('', layerId, changes));
    this.ctx.store.execute(batchCommand(n > 1 ? `Déplacer ${n} éléments` : 'Déplacer un élément', cmds));
  }

  dblclick(p: Point): void {
    // Double-clic sur un tracé sélectionné : ajoute un point à l'endroit cliqué.
    const single = this.singlePath();
    if (single && this.geom.hit('paths', single.path, p)) {
      const pts = single.path.points;
      let best = 0, bestD = Infinity;
      const segs = single.path.closed ? pts.length : pts.length - 1;
      for (let i = 0; i < segs; i++) {
        const d = distToSegment(p, pts[i], pts[(i + 1) % pts.length]);
        if (d < bestD) { bestD = d; best = i; }
      }
      const after = [...pts.slice(0, best + 1), { x: Math.round(p.x), y: Math.round(p.y) }, ...pts.slice(best + 1)];
      this.ctx.store.execute(updateItemsCommand('Ajouter un point', single.layer.id, [{ id: single.path.id, before: { points: pts }, after: { points: after } }]));
      return;
    }
    // Double-clic sur un texte : le modifier.
    const hit = this.geom.hitTest(p, 'labels');
    if (hit) editLabel(this.ctx, hit.layer, hit.item.id);
  }

  private startDrag(p: Point): void {
    const origin: { layer: Layer; item: Item; snapshot: Item }[] = [];
    for (const [layerId, ids] of this.ctx.editor.selectionByLayer()) {
      const layer = this.ctx.store.doc.layers.find((l) => l.id === layerId);
      if (!layer || layer.locked) continue;
      for (const id of ids) {
        const found = findItem(layer, id);
        if (found) origin.push({ layer, item: found.item, snapshot: structuredClone(found.item) });
      }
    }
    this.drag = { start: p, origin, moved: false };
  }

  /** Le tracé sélectionné, s'il est le seul élément sélectionné. */
  private singlePath(): { layer: Layer; path: MapPath } | null {
    const sel = this.ctx.editor.selection;
    if (sel.length !== 1) return null;
    const layer = this.ctx.store.doc.layers.find((l) => l.id === sel[0].layerId);
    const path = layer?.paths.find((x) => x.id === sel[0].id);
    return layer && path && !layer.locked ? { layer, path } : null;
  }

  private handleAt(p: Point): { layer: Layer; path: MapPath; index: number } | null {
    const single = this.singlePath();
    if (!single) return null;
    const r = 8 / this.ctx.viewport.scale;
    const index = single.path.points.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) <= r);
    return index >= 0 ? { ...single, index } : null;
  }

  private toggle(item: SelectionItem): void {
    const { editor } = this.ctx;
    editor.setSelection(
      editor.isSelected(item.layerId, item.id) ? editor.selection.filter((s) => key(s) !== key(item)) : [...editor.selection, item],
    );
  }

  private union(a: SelectionItem[], b: SelectionItem[]): SelectionItem[] {
    const seen = new Set(a.map(key));
    return [...a, ...b.filter((i) => !seen.has(key(i)))];
  }

  /** Éléments dont le centre est dans le rectangle, sur les calques visibles et déverrouillés. */
  private itemsInRect(a: Point, b: Point): SelectionItem[] {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
    const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    const out: SelectionItem[] = [];
    for (const layer of this.ctx.store.doc.layers) {
      if (!layer.visible || layer.locked) continue;
      for (const kind of ITEM_KINDS) {
        for (const item of listOf(layer, kind)) {
          const c = this.geom.center(kind, item);
          if (c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1) out.push({ layerId: layer.id, id: item.id });
        }
      }
    }
    return out;
  }

  private drawOutline(): void {
    const { editor, store, viewport } = this.ctx;
    const g = this.outline.clear();
    if (!editor.selection.length) return;
    // Rectangle autour des tampons et textes ; surlignage le long des tracés.
    const shapes: { pts: number[]; closed: boolean }[] = [];
    for (const [layerId, ids] of editor.selectionByLayer()) {
      const layer = store.doc.layers.find((l) => l.id === layerId);
      if (!layer) continue;
      for (const id of ids) {
        const found = findItem(layer, id);
        if (!found) continue;
        if (found.kind === 'paths') {
          shapes.push({ pts: pathSamples(found.item as MapPath).flatMap((c) => [c.x, c.y]), closed: false });
        } else {
          shapes.push({ pts: this.geom.corners(found.kind, found.item).flatMap((c) => [c.x, c.y]), closed: true });
        }
      }
    }
    // Pixi vide le tracé après chaque stroke : on le redessine pour chaque passe.
    const width = 1.5 / viewport.scale;
    for (const sh of shapes) g.poly(sh.pts, sh.closed);
    g.stroke({ width: width * 3, color: 0x000000, alpha: 0.5, join: 'round' });
    for (const sh of shapes) g.poly(sh.pts, sh.closed);
    g.stroke({ width, color: 0xf0c27a, join: 'round' });

    // Poignées des points d'un tracé sélectionné seul.
    const single = this.singlePath();
    if (single && editor.tool === 'select') {
      const r = 5 / viewport.scale;
      for (const q of single.path.points) g.circle(q.x, q.y, r);
      g.fill({ color: 0xffffff });
      for (const q of single.path.points) g.circle(q.x, q.y, r);
      g.stroke({ width: width * 1.5, color: 0x000000 });
    }
  }

  private drawMarquee(): void {
    const g = this.marqueeGfx.clear();
    const m = this.marquee;
    if (!m || !m.moved) return;
    const x = Math.min(m.start.x, m.end.x), y = Math.min(m.start.y, m.end.y);
    const w = Math.abs(m.end.x - m.start.x), h = Math.abs(m.end.y - m.start.y);
    g.rect(x, y, w, h)
      .fill({ color: 0xf0c27a, alpha: 0.08 })
      .stroke({ width: 1.5 / this.ctx.viewport.scale, color: 0xf0c27a });
  }
}
