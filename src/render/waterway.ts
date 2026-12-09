import type { Graphics } from 'pixi.js';
import type { PathStyle } from '../doc/document';
import { dashPolyline, polylineLength, type P } from '../geo/curve';
import { ClipType, FillRule, PolyTree64, booleanOpWithPolyTree, type PolyPath64 } from 'clipper2-ts';
import { mulberry32, normals, resample, seedOf } from './fissure';

/* Rivières et routes « dessinées » : méandres, berges, halo, liserés. */

function rgb(color: string): [number, number, number] {
  const h = color.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Mélange la couleur avec du noir (k < 0) ou du blanc (k > 0). */
function shade(color: string, k: number): number {
  const [r, g, b] = rgb(color);
  const f = (c: number) => Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k);
  return (f(r) << 16) | (f(g) << 8) | f(b);
}

/**
 * Ondulation douce de la ligne (méandres), nulle aux extrémités : un tracé posé en quelques points
 * prend une allure naturelle. Même forme à chaque affichage (graine tirée du tracé).
 */
function meander(pts: P[], amp: number, wave: number, rnd: () => number): P[] {
  const len = polylineLength(pts);
  if (len < wave * 0.5 || amp <= 0) return pts;
  const line = resample(pts, Math.max(4, wave / 24));
  const n = normals(line);
  const ph1 = rnd() * 6.28, ph2 = rnd() * 6.28, ph3 = rnd() * 6.28;
  let d = 0;
  return line.map((p, i) => {
    if (i > 0) d += Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y);
    const t = d / len;
    const env = Math.min(1, t * 6, (1 - t) * 6); // s'annule aux deux bouts
    const o = amp * env * (Math.sin(d / wave * 6.28 + ph1) * 0.65
      + Math.sin(d / (wave * 0.55) * 6.28 + ph2) * 0.1
      + Math.sin(d / (wave * 2.7) * 6.28 + ph3) * 0.45);
    return { x: p.x + n[i].x * o, y: p.y + n[i].y * o };
  });
}

/** Bande autour de la ligne ; half(i, t) = demi-largeur au point i (t = position 0..1), shift = décalage latéral. */
function band(pts: P[], half: (i: number, t: number) => number, shift = 0): number[] {
  const n = normals(pts);
  const len = polylineLength(pts) || 1;
  const left: number[] = [], right: number[] = [];
  let d = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    const h = half(i, d / len);
    const cx = pts[i].x + n[i].x * shift * h, cy = pts[i].y + n[i].y * shift * h;
    left.push(cx + n[i].x * h, cy + n[i].y * h);
    right.unshift(cx - n[i].x * h, cy - n[i].y * h);
  }
  return [...left, ...right];
}


/**
 * Remplit une bande en la nettoyant d'abord : dans un virage serré, ses deux bords se croisent et le remplissage
 * direct dessinerait des triangles parasites. Union (règle non nulle) en coordonnées × 8 pour garder le sous-pixel.
 */
const K = 8;
function fillBand(g: Graphics, flat: number[], style: { color: number | string; alpha?: number }): void {
  const path: { x: number; y: number }[] = [];
  for (let i = 0; i < flat.length; i += 2) path.push({ x: Math.round(flat[i] * K), y: Math.round(flat[i + 1] * K) });
  const tree = new PolyTree64();
  booleanOpWithPolyTree(ClipType.Union, [path], null, tree, FillRule.NonZero);
  const pts = (p: { x: number; y: number }[]) => p.flatMap((q) => [q.x / K, q.y / K]);
  const draw = (node: PolyPath64) => {
    for (let i = 0; i < node.count; i++) {
      const outer = node.child(i);
      if (!outer.poly) continue;
      g.poly(pts(outer.poly)).fill(style);
      for (let j = 0; j < outer.count; j++) {
        const hole = outer.child(j);
        if (hole.poly) g.poly(pts(hole.poly)).cut();
      }
      for (let j = 0; j < outer.count; j++) draw(outer.child(j));
    }
  };
  draw(tree);
}
/** Tracé d'une rivière : méandres et demi-largeur en chaque point (même résultat à chaque appel). */
function riverShape(pts: P[], st: PathStyle) {
  const W = st.width;
  const rnd = mulberry32(seedOf(pts));
  const line = meander(pts, W * 1.5, Math.max(W * 26, 300), rnd);
  // Largeur : progressive de la source à l'embouchure, avec de légères variations.
  const ph = rnd() * 6.28;
  const wobble = line.map((_, i) => 1 + 0.12 * Math.sin(i * 0.21 + ph) + 0.06 * Math.sin(i * 0.67 + ph * 2));
  const half = (i: number, t: number) => (W * (0.22 + 0.78 * Math.sqrt(t)) / 2) * wobble[i];
  const end = line[line.length - 1];
  return { W, line, half, end, endHalf: half(line.length - 1, 1) };
}

/** Lit de la rivière (polygones à plat) : la zone que la rivière creuse dans la terre. */
export function riverBed(pts: P[], st: PathStyle): number[][] {
  const { line, half, end, endHalf } = riverShape(pts, st);
  const circle: number[] = [];
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    circle.push(end.x + Math.cos(a) * endHalf, end.y + Math.sin(a) * endHalf);
  }
  return [band(line, half), circle];
}

/**
 * Rivière : fine à la source (début), large à l'embouchure (fin), berges sombres, reflet clair.
 * Creusée (st.carve) : la terre est découpée par le calque Terre & mer (berges et ombre comprises) ;
 * ici, seulement la terre humide autour.
 */
export function drawRiver(g: Graphics, pts: P[], st: PathStyle): void {
  const { W, line, half, end, endHalf } = riverShape(pts, st);

  // Halo des rives (terre humide, végétation).
  fillBand(g, band(line, (i, t) => half(i, t) * 2.6 + W * 0.15), { color: shade(st.color, -0.35), alpha: 0.07 });
  fillBand(g, band(line, (i, t) => half(i, t) * 1.75 + W * 0.08), { color: shade(st.color, -0.3), alpha: 0.1 });

  // Creusée : l'eau est la mer elle-même (rien à peindre par-dessus, sinon le reflet déborderait en mer).
  if (st.carve) return;

  // Berge sombre.
  const edge = Math.max(1.2, W * 0.1);
  fillBand(g, band(line, (i, t) => half(i, t) + edge), { color: shade(st.color, -0.5), alpha: 0.9 });
  g.circle(end.x, end.y, endHalf + edge).fill({ color: shade(st.color, -0.5), alpha: 0.9 });
  // Eau.
  fillBand(g, band(line, half), { color: st.color });
  g.circle(end.x, end.y, endHalf).fill({ color: st.color });
  // Eau plus claire au milieu, reflet décalé d'un côté.
  fillBand(g, band(line, (i, t) => half(i, t) * 0.55), { color: shade(st.color, 0.12), alpha: 0.6 });
  fillBand(g, band(line, (i, t) => half(i, t) * 0.16, 1.8), { color: shade(st.color, 0.55), alpha: 0.45 });
}

/** Route, sentier, frontière : trace au sol, tirets bordés, liseré central. */
export function drawRoad(g: Graphics, pts: P[], st: PathStyle, closed: boolean): void {
  const W = st.width;
  const rnd = mulberry32(seedOf(pts));
  const line = closed ? pts : meander(pts, W * 1.6, Math.max(W * 110, 600), rnd);
  const dotted = st.dash.length >= 2 && st.dash[0] < 0.2;
  const border = st.dash.length > 2;

  // Trace au sol (terre battue) ou halo de la frontière.
  g.poly(line.flatMap((p) => [p.x, p.y]), false);
  g.stroke({ width: W * (border ? 3.4 : 2.6), color: st.color, alpha: border ? 0.13 : 0.14, cap: 'round', join: 'round' });
  g.poly(line.flatMap((p) => [p.x, p.y]), false);
  g.stroke({ width: W * 1.5, color: shade(st.color, 0.35), alpha: dotted ? 0.12 : 0.16, cap: 'round', join: 'round' });

  const dashes = dashPolyline(line, st.dash.map((d) => d * W));
  const strokeAll = (width: number, color: number | string, alpha: number) => {
    if (!dashes.length) return;
    for (const d of dashes) g.poly(d.flatMap((p) => [p.x, p.y]), false);
    g.stroke({ width, color, alpha, cap: 'round', join: 'round' });
  };
  if (dotted) {
    strokeAll(W * 1.35, shade(st.color, -0.45), 0.55);
    strokeAll(W, st.color, 1);
    return;
  }
  // Ombre portée légère sous les tirets, puis les tirets.
  strokeAll(W * 1.25, shade(st.color, -0.5), 0.35);
  strokeAll(W, st.color, 1);
}
