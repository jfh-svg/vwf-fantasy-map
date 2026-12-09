import { Graphics } from 'pixi.js';
import type { Label, Layer, MapPath, Stamp } from '../doc/document';
import { removeItemsCommand } from '../doc/items';
import { batchCommand } from '../doc/store';
import { distToPolyline } from '../geo/curve';
import { pathSamples } from '../render/pathDraw';
import type { Point, ToolContext, ToolHandler } from './context';

type Kind = 'stamps' | 'paths' | 'labels';
type Item = Stamp | MapPath | Label;
interface Removed { layer: Layer; kind: Kind; item: Item; index: number }

/** Gomme : efface les tampons, tracés et textes touchés par le pinceau. */
export class EraserTool implements ToolHandler {
  private ring = new Graphics();
  private cursor: Point | null = null;
  /** Éléments retirés pendant le trait, avec leur rang d'origine (pour pouvoir les remettre). */
  private stroke: Removed[] | null = null;

  constructor(private ctx: ToolContext) {
    ctx.renderer.tools.addChild(this.ring);
    ctx.editor.onChange(() => this.drawRing());
    ctx.viewport.onChange(() => this.drawRing());
  }

  activate(): void { this.ctx.viewport.cursorStyle = 'none'; }
  deactivate(): void { this.commit(); this.cursor = null; this.drawRing(); }
  leave(): void { this.cursor = null; this.drawRing(); }

  down(p: Point): void {
    const layers = this.targetLayers();
    if (!layers.length) {
      const layer = this.ctx.editor.activeLayer;
      this.ctx.editor.notify(layer ? `Le calque « ${layer.name} » est verrouillé ou masqué.` : 'Aucun calque modifiable.');
      return;
    }
    this.stroke = [];
    this.erase(p);
  }

  move(p: Point): void {
    this.cursor = p;
    this.drawRing();
    if (this.stroke) this.erase(p);
  }

  up(): void { this.commit(); }

  private targetLayers(): Layer[] {
    const { editor, store } = this.ctx;
    const ok = (l: Layer) => l.visible && !l.locked;
    if (editor.eraser.activeLayerOnly) {
      const a = editor.activeLayer;
      return a && ok(a) ? [a] : [];
    }
    return store.doc.layers.filter(ok);
  }

  /** L'élément est-il sous le pinceau ? (tampon / texte : sa zone centrale ; tracé : n'importe quel point du trait) */
  private hit(kind: Kind, item: Item, p: Point, r: number): boolean {
    if (kind === 'stamps') {
      const s = item as Stamp;
      const reach = r + s.size * 0.25;
      return (s.x - p.x) ** 2 + (s.y - p.y) ** 2 <= reach * reach;
    }
    if (kind === 'labels') {
      const l = item as Label;
      const reach = r + l.style.size * 0.5;
      return (l.x - p.x) ** 2 + (l.y - p.y) ** 2 <= reach * reach;
    }
    const path = item as MapPath;
    return distToPolyline(p, pathSamples(path)) <= r + path.style.width / 2;
  }

  private erase(p: Point): void {
    const r = this.ctx.editor.eraser.radius;
    const removed: Removed[] = [];
    for (const layer of this.targetLayers()) {
      for (const kind of ['stamps', 'paths', 'labels'] as const) {
        const list = (layer[kind] ?? []) as Item[];
        for (let i = list.length - 1; i >= 0; i--) {
          if (this.hit(kind, list[i], p, r)) removed.push({ layer, kind, item: list[i], index: i });
        }
      }
    }
    if (!removed.length) return;
    this.ctx.store.preview(() => {
      // indices décroissants par liste : pas de décalage
      for (const x of removed) (x.layer[x.kind] as Item[]).splice(x.index, 1);
    });
    this.stroke!.push(...removed);
  }

  private commit(): void {
    const stroke = this.stroke;
    this.stroke = null;
    if (!stroke?.length) return;
    // Remet tout en place (ordre inverse), puis efface via une commande annulable.
    for (const x of [...stroke].reverse()) (x.layer[x.kind] as Item[]).splice(x.index, 0, x.item);
    const byLayer = new Map<string, string[]>();
    for (const x of stroke) {
      if (!byLayer.has(x.layer.id)) byLayer.set(x.layer.id, []);
      byLayer.get(x.layer.id)!.push(x.item.id);
    }
    const doc = this.ctx.store.doc;
    const cmds = [...byLayer].map(([layerId, ids]) => removeItemsCommand(doc, layerId, ids));
    const n = stroke.length;
    this.ctx.store.execute(batchCommand(n > 1 ? `Effacer ${n} éléments` : 'Effacer un élément', cmds));
  }

  private drawRing(): void {
    const g = this.ring.clear();
    if (this.ctx.editor.tool !== 'eraser' || !this.cursor) return;
    const w = 1.5 / this.ctx.viewport.scale;
    const { x, y } = this.cursor;
    const r = this.ctx.editor.eraser.radius;
    // Pixi vide le tracé après chaque fill/stroke : on redessine le cercle pour chaque passe.
    g.circle(x, y, r).fill({ color: 0xffffff, alpha: 0.08 });
    g.circle(x, y, r).stroke({ width: w * 3, color: 0x000000, alpha: 0.5 });
    g.circle(x, y, r).stroke({ width: w, color: 0xffffff });
  }
}
