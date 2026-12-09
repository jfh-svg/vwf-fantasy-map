import type { Label, Layer, MapPath, Stamp } from '../doc/document';
import { ITEM_KINDS, listOf, type Item, type ItemKind } from '../doc/items';
import { distToPolyline, type P } from '../geo/curve';
import { pathSamples } from '../render/pathDraw';
import { containsPoint, corners as stampCorners, stampZ } from '../render/stampMath';
import type { ToolContext } from './context';

export interface Hit { layer: Layer; kind: ItemKind; item: Item }

function rectCorners(cx: number, cy: number, hw: number, hh: number, deg: number): P[] {
  const r = (deg * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({ x: cx + x * cos - y * sin, y: cy + x * sin + y * cos }));
}

function inRect(p: P, cx: number, cy: number, hw: number, hh: number, deg: number): boolean {
  const r = (-deg * Math.PI) / 180;
  const dx = p.x - cx, dy = p.y - cy;
  return Math.abs(dx * Math.cos(r) - dy * Math.sin(r)) <= hw && Math.abs(dx * Math.sin(r) + dy * Math.cos(r)) <= hh;
}

function bbox(pts: P[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return { x0, y0, x1, y1 };
}

/** Géométrie commune aux tampons, textes et tracés : contours, centre, test de clic, ordre. */
export class ItemGeometry {
  constructor(private ctx: ToolContext) {}

  private labelHalf(l: Label): { hw: number; hh: number } {
    const s = this.ctx.renderer.labelSize(l.id);
    if (s) return { hw: s.width / 2, hh: s.height / 2 };
    return { hw: (l.text.length * l.style.size * 0.55) / 2 + 4, hh: l.style.size * 0.7 };
  }

  corners(kind: ItemKind, item: Item): P[] {
    if (kind === 'stamps') return stampCorners(item as Stamp, this.ctx.library.texture((item as Stamp).asset));
    if (kind === 'labels') {
      const l = item as Label, { hw, hh } = this.labelHalf(l);
      return rectCorners(l.x, l.y, hw, hh, l.rotation);
    }
    const p = item as MapPath, b = bbox(pathSamples(p)), w = p.style.width / 2;
    return [{ x: b.x0 - w, y: b.y0 - w }, { x: b.x1 + w, y: b.y0 - w }, { x: b.x1 + w, y: b.y1 + w }, { x: b.x0 - w, y: b.y1 + w }];
  }

  center(kind: ItemKind, item: Item): P {
    if (kind !== 'paths') return { x: (item as Stamp).x, y: (item as Stamp).y };
    const b = bbox((item as MapPath).points);
    return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  }

  hit(kind: ItemKind, item: Item, p: P): boolean {
    if (kind === 'stamps') return containsPoint(item as Stamp, this.ctx.library.texture((item as Stamp).asset), p.x, p.y);
    if (kind === 'labels') {
      const l = item as Label, { hw, hh } = this.labelHalf(l);
      return inRect(p, l.x, l.y, hw, hh, l.rotation);
    }
    const path = item as MapPath;
    const tol = 6 / this.ctx.viewport.scale;
    return distToPolyline(p, pathSamples(path)) <= path.style.width / 2 + tol;
  }

  private z(layer: Layer, kind: ItemKind, item: Item, index: number): number {
    if (kind === 'stamps') return stampZ(layer, item as Stamp, index, this.ctx.library.texture((item as Stamp).asset));
    return (kind === 'labels' ? 1e6 : -1e6) + index;
  }

  /** Élément le plus haut sous le point, sur les calques visibles et déverrouillés (filtre de type optionnel). */
  hitTest(p: P, only?: ItemKind): Hit | null {
    for (const layer of [...this.ctx.store.doc.layers].reverse()) {
      if (!layer.visible || layer.locked) continue;
      const candidates = ITEM_KINDS.filter((k) => !only || k === only).flatMap((kind) =>
        listOf(layer, kind).map((item, i) => ({ kind, item, z: this.z(layer, kind, item, i) })),
      );
      candidates.sort((a, b) => b.z - a.z);
      for (const c of candidates) if (this.hit(c.kind, c.item, p)) return { layer, kind: c.kind, item: c.item };
    }
    return null;
  }
}
