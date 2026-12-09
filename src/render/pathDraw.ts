import type { Graphics } from 'pixi.js';
import type { MapPath } from '../doc/document';
import { drawCliff } from './cliff';
import { drawFissure } from './fissure';
import { smoothCurve, type P } from '../geo/curve';
import { drawRiver, drawRoad, riverBed } from './waterway';
import { drawMist } from './mist';

/** Points réellement dessinés (courbe lissée ou ligne brisée). */
export function pathSamples(path: Pick<MapPath, 'points' | 'closed' | 'style'>): P[] {
  const pts = path.points;
  if (pts.length < 2) return pts.slice();
  if (path.style.smooth && pts.length >= 3) return smoothCurve(pts, path.closed);
  return path.closed ? [...pts, pts[0]] : pts.slice();
}

export function drawPath(g: Graphics, path: Pick<MapPath, 'points' | 'closed' | 'style'>): void {
  const st = path.style;
  g.alpha = st.opacity;
  const pts = pathSamples(path);
  if (pts.length < 2) {
    if (pts.length === 1) g.circle(pts[0].x, pts[0].y, st.width / 2).fill({ color: st.color });
    return;
  }
  if (st.mist) {
    drawMist(g, pts, st, path.closed);
    return;
  }
  if (st.cliff) {
    drawCliff(g, pts, st, path.closed);
    return;
  }
  if (st.fissure) {
    drawFissure(g, pts, st);
    return;
  }
  if (st.taper && !path.closed) {
    drawRiver(g, pts, st); // fine à la source, large à l'embouchure
    return;
  }
  drawRoad(g, pts, st, path.closed);
}

/** Rivière qui creuse la terre : elle doit être affichée comme rivière, ouverte, avec l'option « creuser ». */
export const carvesLand = (path: Pick<MapPath, 'points' | 'closed' | 'style'>): boolean => {
  const st = path.style;
  return !!st.carve && st.taper && !path.closed && !st.mist && !st.cliff && !st.fissure && path.points.length >= 2;
};

/** Lit creusé par une rivière (polygones à plat), ou rien. */
export function carvedBed(path: Pick<MapPath, 'points' | 'closed' | 'style'>): number[][] {
  if (!carvesLand(path)) return [];
  const pts = pathSamples(path);
  return pts.length >= 2 ? riverBed(pts, path.style) : [];
}
