import type { LandStyle, MapDocument } from './document';
import type { Command } from './store';

const landOf = (doc: MapDocument, layerId: string) => {
  const land = doc.layers.find((l) => l.id === layerId)?.land;
  if (!land) throw new Error(`Calque de terre introuvable : ${layerId}`);
  return land;
};

/** Remplace les contours de terre (les tableaux sont traités comme immuables). */
export function setLandCommand(label: string, layerId: string, before: number[][], after: number[][]): Command {
  return {
    label,
    apply: (doc) => { landOf(doc, layerId).rings = after; },
    revert: (doc) => { landOf(doc, layerId).rings = before; },
  };
}

export function setLandStyleCommand(label: string, layerId: string, before: LandStyle, after: LandStyle): Command {
  const b = { ...before }, a = { ...after };
  return {
    label,
    apply: (doc) => { landOf(doc, layerId).style = { ...a }; },
    revert: (doc) => { landOf(doc, layerId).style = { ...b }; },
  };
}
