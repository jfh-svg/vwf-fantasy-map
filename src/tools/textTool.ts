import { Graphics } from 'pixi.js';
import { newId, type Label, type Layer } from '../doc/document';
import { addItemsCommand, updateItemsCommand } from '../doc/items';
import { midpoint, polylineLength, simplify, type P } from '../geo/curve';
import { ensureLayerOfKind, type Point, type ToolContext, type ToolHandler } from './context';
import { ItemGeometry } from './itemGeom';

/** Ouvre la saisie sur un texte existant. */
export function editLabel(ctx: ToolContext, layer: Layer, id: string): void {
  const label = layer.labels.find((l) => l.id === id);
  if (!label) return;
  ctx.editor.setSelection([{ layerId: layer.id, id }]);
  ctx.labelEditor.open(label, label.text, (text) => {
    if (text === label.text) return;
    ctx.store.execute(updateItemsCommand('Modifier le texte', layer.id, [{ id, before: { text: label.text }, after: { text } }]));
  });
}

/**
 * Clic : nouveau texte à cet endroit ; clic sur un texte existant : le modifier.
 * Glisser : dessiner la ligne que suivra le texte (fleuve, chaîne de montagnes, mer…).
 */
export class TextTool implements ToolHandler {
  private geom: ItemGeometry;
  private stroke: { layer: Layer; points: P[] } | null = null;
  private preview = new Graphics();

  constructor(private ctx: ToolContext) {
    this.geom = new ItemGeometry(ctx);
    ctx.renderer.tools.addChild(this.preview);
  }

  activate(): void { this.ctx.viewport.cursorStyle = 'text'; }
  deactivate(): void { this.cancel(); }
  leave(): void {}

  down(p: Point): void {
    const hit = this.geom.hitTest(p, 'labels');
    if (hit) {
      editLabel(this.ctx, hit.layer, hit.item.id);
      return;
    }
    const layer = ensureLayerOfKind(this.ctx, 'text', 'Texte');
    if (!layer) return;
    this.stroke = { layer, points: [{ x: p.x, y: p.y }] };
  }

  move(p: Point): void {
    if (!this.stroke) return;
    const pts = this.stroke.points;
    const last = pts[pts.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) * this.ctx.viewport.scale < 4) return;
    pts.push({ x: p.x, y: p.y });
    const k = 1 / this.ctx.viewport.scale;
    this.preview.clear().poly(pts.flatMap((q) => [q.x, q.y]), false).stroke({ width: 2 * k, color: 0x2b6cb0, alpha: 0.9 });
  }

  up(): void {
    const s = this.stroke;
    this.cancel();
    if (!s) return;
    const dragged = polylineLength(s.points) * this.ctx.viewport.scale > 30;
    let at = { x: Math.round(s.points[0].x), y: Math.round(s.points[0].y) };
    let path: P[] | undefined;
    if (dragged) {
      // Ligne simplifiée, ancrée en son milieu (les lettres s'y centrent), en coordonnées relatives.
      const pts = simplify(s.points, 3 / this.ctx.viewport.scale);
      at = midpoint(pts);
      path = pts.map((q) => ({ x: Math.round(q.x - at.x), y: Math.round(q.y - at.y) }));
    }
    this.ctx.editor.setSelection([]);
    this.ctx.labelEditor.open(at, '', (text) => {
      const label: Label = { id: newId(), text, x: at.x, y: at.y, rotation: 0, style: structuredClone(this.ctx.editor.labelStyle) };
      if (path) label.path = path;
      this.ctx.store.execute(addItemsCommand(s.layer.id, 'labels', [label], path ? 'Ajouter un texte sur tracé' : 'Ajouter un texte'));
      this.ctx.editor.setSelection([{ layerId: s.layer.id, id: label.id }]);
    });
  }

  private cancel(): void {
    this.stroke = null;
    this.preview.clear();
  }
}
