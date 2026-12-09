import type { Layer, Stamp } from '../doc/document';
import type { Texture } from 'pixi.js';

/** Demi-largeur et demi-hauteur d'un élément, en pixels de carte (avant rotation). */
export function halfExtents(stamp: Pick<Stamp, 'size'>, tex: Texture | null): { hw: number; hh: number } {
  if (!tex || !tex.width || !tex.height) return { hw: stamp.size / 2, hh: stamp.size / 2 };
  const k = stamp.size / Math.max(tex.width, tex.height);
  return { hw: (tex.width * k) / 2, hh: (tex.height * k) / 2 };
}

/** Ordre d'affichage : par le bas de l'élément si le tri par profondeur est actif, sinon ordre de pose. */
export function stampZ(layer: Layer, stamp: Stamp, index: number, tex: Texture | null): number {
  return layer.depthSort ? stamp.y + halfExtents(stamp, tex).hh + index * 1e-6 : index;
}

/** Coins de l'élément (avec rotation), pour l'affichage de la sélection. */
export function corners(stamp: Stamp, tex: Texture | null): { x: number; y: number }[] {
  const { hw, hh } = halfExtents(stamp, tex);
  const r = (stamp.rotation * Math.PI) / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({
    x: stamp.x + x * cos - y * sin,
    y: stamp.y + x * sin + y * cos,
  }));
}

export function containsPoint(stamp: Stamp, tex: Texture | null, px: number, py: number): boolean {
  const { hw, hh } = halfExtents(stamp, tex);
  const r = (-stamp.rotation * Math.PI) / 180;
  const dx = px - stamp.x, dy = py - stamp.y;
  const lx = dx * Math.cos(r) - dy * Math.sin(r);
  const ly = dx * Math.sin(r) + dy * Math.cos(r);
  return Math.abs(lx) <= hw && Math.abs(ly) <= hh;
}
