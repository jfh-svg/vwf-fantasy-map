import type { Graphics } from 'pixi.js';
import type { PathStyle } from '../doc/document';
import { distToPolyline, polylineLength, type P } from '../geo/curve';
import { mulberry32, normals, resample, seedOf } from './fissure';

/*
 * Brume : volutes douces dessinées sans filtre (un flou coûterait une texture géante au zoom).
 * Chaque volute est une ellipse en couches concentriques très transparentes : le centre est plus dense,
 * le bord se fond. Ligne ouverte = banc de brume le long du tracé ; tracé fermé = nappe qui remplit la zone.
 */

/** Ellipse orientée (polygone). */
function ellipse(cx: number, cy: number, rx: number, ry: number, angle: number, n = 22): number[] {
  const c = Math.cos(angle), s = Math.sin(angle);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    out.push(cx + x * c - y * s, cy + x * s + y * c);
  }
  return out;
}

/** Volute floue : couches de plus en plus petites, chacune très transparente. */
function puff(g: Graphics, x: number, y: number, rx: number, ry: number, angle: number, color: string, alpha: number, layers = 7): void {
  for (let k = 0; k < layers; k++) {
    const f = 1 - (k / layers) * 0.85;
    g.poly(ellipse(x, y, rx * f, ry * f, angle)).fill({ color, alpha });
  }
}

/** Gaussienne approchée, centrée, environ dans [-1, 1]. */
const gauss = (rnd: () => number) => (rnd() + rnd() + rnd() - 1.5) / 1.5;

function pointInPoly(p: P, poly: P[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function drawMist(g: Graphics, pts: P[], st: PathStyle, closed: boolean): void {
  const W = st.width;
  const rnd = mulberry32(seedOf(pts));
  if (closed) drawMistArea(g, pts, W, st.color, rnd);
  else drawMistBand(g, pts, W, st.color, rnd);
}

/** Bruit doux (somme de sinus à phases aléatoires), valeur dans [0, 1] : rend la brume inégale, par amas. */
function noise2(rnd: () => number, scale: number): (x: number, y: number) => number {
  const w = Array.from({ length: 4 }, (_, i) => {
    const a = rnd() * Math.PI, f = (1 + i * 0.83) / scale;
    return { cx: Math.cos(a) * f, cy: Math.sin(a) * f, ph: rnd() * 6.28, k: 1 / (1 + i * 0.6) };
  });
  const tot = w.reduce((s, o) => s + o.k, 0);
  return (x, y) => 0.5 + 0.5 * w.reduce((s, o) => s + o.k * Math.sin(x * o.cx + y * o.cy + o.ph), 0) / tot;
}

/** Banc de brume le long de la ligne ; W = largeur du banc. Inégal (amas, trouées), effilé aux bouts. */
function drawMistBand(g: Graphics, pts: P[], W: number, color: string, rnd: () => number): void {
  const len = polylineLength(pts);
  const line = resample(pts, Math.max(4, W * 0.1));
  const n = normals(line);
  const dens = noise2(rnd, W * 1.6);
  // Voile de fond : grandes volutes très pâles, continues, qui lient les amas.
  {
    const veil = resample(pts, Math.max(4, W * 0.35));
    const vn = normals(veil);
    let dv = 0;
    for (let i = 0; i < veil.length; i++) {
      if (i > 0) dv += Math.hypot(veil[i].x - veil[i - 1].x, veil[i].y - veil[i - 1].y);
      const t = len ? dv / len : 0;
      const env = Math.min(1, t * 5, (1 - t) * 5);
      const off = gauss(rnd) * W * 0.15;
      const r = W * (0.55 + rnd() * 0.25) * (0.3 + 0.7 * env);
      puff(g, veil[i].x + vn[i].x * off, veil[i].y + vn[i].y * off, r, r * 0.55, Math.atan2(vn[i].x, -vn[i].y), color, 0.016);
    }
  }
  let d = 0;
  for (let i = 0; i < line.length; i++) {
    if (i > 0) d += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y);
    const t = len ? d / len : 0;
    const env = Math.min(1, t * 5, (1 - t) * 5);
    const p = line[i];
    const tang = Math.atan2(n[i].x, -n[i].y); // direction du tracé
    for (let k = 0; k < 2; k++) {
      const off = gauss(rnd) * W * 0.42;
      const x = p.x + n[i].x * off, y = p.y + n[i].y * off;
      const q = dens(x, y);
      const den = env * (0.15 + 0.85 * q * q);
      if (rnd() > den + 0.15) continue; // trouées
      const rx = W * (0.18 + rnd() * 0.42) * (0.45 + 0.55 * den);
      puff(g, x, y, rx, rx * (0.45 + rnd() * 0.3), tang + gauss(rnd) * 0.35, color, 0.026);
      // Filaments : traînées fines et allongées qui débordent du banc.
      if (rnd() < 0.06 * den) {
        const fx = x + n[i].x * gauss(rnd) * W * 0.35, fy = y + n[i].y * gauss(rnd) * W * 0.35;
        const fr = W * (0.5 + rnd() * 0.6);
        puff(g, fx, fy, fr, fr * (0.06 + rnd() * 0.05), tang + gauss(rnd) * 0.15, color, 0.05, 3);
      }
    }
  }
}

/** Nappe de brume dans un contour fermé ; W = taille des volutes. Par amas, bords fondus et irréguliers. */
function drawMistArea(g: Graphics, poly: P[], W: number, color: string, rnd: () => number): void {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of poly) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  const dens = noise2(rnd, W * 2.2);
  const edge = noise2(rnd, W * 1.1);
  const cell = Math.max(6, W * 0.22);
  // Garde-fou : pas plus de ~5000 essais, quitte à espacer les volutes.
  const tries = Math.min(5000, Math.ceil(((x1 - x0) * (y1 - y0)) / (cell * cell)));
  const big = Math.sqrt(((x1 - x0) * (y1 - y0)) / tries) / cell; // > 1 si on a dû espacer
  const fade = W * 1.1;
  // Voile de fond : grandes volutes très pâles sur toute la zone, fondues vers les bords.
  const vs = Math.max(cell * 3, Math.sqrt(((x1 - x0) * (y1 - y0)) / 900));
  for (let y = y0; y <= y1; y += vs * 0.7) {
    for (let x = x0; x <= x1; x += vs) {
      const p = { x: x + (rnd() - 0.5) * vs, y: y + (rnd() - 0.5) * vs * 0.7 };
      if (!pointInPoly(p, poly)) continue;
      const e = Math.min(1, distToPolyline(p, poly) / (fade * 1.4));
      const r = vs * (0.8 + rnd() * 0.3) * (0.35 + 0.65 * e * e * (3 - 2 * e));
      puff(g, p.x, p.y, r, r * 0.6, gauss(rnd) * 0.15, color, 0.016);
    }
  }
  for (let k = 0; k < tries; k++) {
    const p = { x: x0 + rnd() * (x1 - x0), y: y0 + rnd() * (y1 - y0) };
    if (!pointInPoly(p, poly)) continue;
    const e = Math.max(0, Math.min(1, distToPolyline(p, poly) / fade - 0.35 * edge(p.x, p.y) + 0.1));
    const env = e * e * (3 - 2 * e);
    const q = dens(p.x, p.y);
    const den = env * (0.2 + 0.8 * q * q);
    if (rnd() > den + 0.1) continue;
    const rx = W * (0.35 + rnd() * 0.6) * (0.4 + 0.6 * den) * big;
    // La brume dérive à l'horizontale : volutes un peu aplaties, à peine inclinées.
    puff(g, p.x, p.y, rx, rx * (0.45 + rnd() * 0.3), gauss(rnd) * 0.2, color, 0.026);
    if (rnd() < 0.04 * den) {
      const fr = W * (0.6 + rnd() * 0.8);
      puff(g, p.x, p.y + gauss(rnd) * W * 0.2, fr, fr * (0.05 + rnd() * 0.05), gauss(rnd) * 0.1, color, 0.05, 3);
    }
  }
}
