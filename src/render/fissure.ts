import type { Graphics } from 'pixi.js';
import type { PathStyle } from '../doc/document';
import { polylineLength, type P } from '../geo/curve';

/** Couleur du rebord (terre éclairée au bord de la faille). */
const RIM = 0xeadcb8;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Graine stable tirée du tracé : la faille garde la même forme d'un affichage à l'autre. */
export function seedOf(pts: P[]): number {
  let h = 2166136261;
  const mix = (v: number) => { h = Math.imul(h ^ Math.round(v), 16777619); };
  mix(pts.length);
  mix(pts[0].x); mix(pts[0].y);
  const last = pts[pts.length - 1];
  mix(last.x); mix(last.y);
  return h >>> 0;
}

/** Ré-échantillonne une polyligne à pas régulier. */
export function resample(pts: P[], step: number): P[] {
  const out: P[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    let d = step - carry;
    while (d <= seg) {
      const t = d / seg;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      d += step;
    }
    carry = seg - (d - step);
  }
  const last = pts[pts.length - 1];
  if (Math.hypot(last.x - out[out.length - 1].x, last.y - out[out.length - 1].y) > step * 0.3) out.push(last);
  else out[out.length - 1] = last;
  return out;
}

export function normals(pts: P[]): P[] {
  return pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
  });
}

interface Crack { center: P[]; half: number[] }

/** Polygone d'une fissure (demi-largeur par point), éventuellement élargi de `grow`. */
function outline(c: Crack, grow = 0, dy = 0): number[] {
  const n = normals(c.center);
  const left: P[] = [], right: P[] = [];
  for (let i = 0; i < c.center.length; i++) {
    const h = c.half[i] + (c.half[i] > 0.01 ? grow : grow * 0.3);
    left.push({ x: c.center[i].x + n[i].x * h, y: c.center[i].y + n[i].y * h + dy });
    right.push({ x: c.center[i].x - n[i].x * h, y: c.center[i].y - n[i].y * h + dy });
  }
  return [...left, ...right.reverse()].flatMap((p) => [p.x, p.y]);
}

/** Bande éclairée sur la paroi du haut (celle qu'on voit depuis le sud), pour donner de la profondeur. */
function wallBand(c: Crack): number[] {
  const n = normals(c.center);
  let sy = 0;
  for (const v of n) sy += v.y;
  const s = sy > 0 ? -1 : 1; // côté dont la normale pointe vers le haut de la carte
  const edge: P[] = [], inner: P[] = [];
  for (let i = 0; i < c.center.length; i++) {
    const h = c.half[i] * s;
    edge.push({ x: c.center[i].x + n[i].x * h, y: c.center[i].y + n[i].y * h });
    inner.push({ x: c.center[i].x + n[i].x * h * 0.15, y: c.center[i].y + n[i].y * h * 0.15 });
  }
  return [...edge, ...inner.reverse()].flatMap((p) => [p.x, p.y]);
}

/** Ligne brisée irrégulière autour d'un tracé de base, plus large au milieu, pointue aux bouts. */
function jagged(base: P[], width: number, rnd: () => number, rootHalf?: number): Crack {
  const step = Math.max(3, width * (0.9 + rnd() * 0.3));
  const pts = resample(base, step);
  const n = normals(pts);
  const total = polylineLength(pts) || 1;
  // Ondulation ample : valeurs aléatoires tous les K points, interpolées en douceur.
  const K = 5;
  const knots = Array.from({ length: Math.ceil(pts.length / K) + 2 }, () => rnd() * 2 - 1);
  const wander = (i: number) => {
    const f = i / K, k = Math.floor(f), u = (1 - Math.cos((f - k) * Math.PI)) / 2;
    return knots[k] * (1 - u) + knots[k + 1] * u;
  };
  const center: P[] = [], half: number[] = [];
  let dist = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) dist += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    const t = dist / total;
    const env = rootHalf === undefined ? Math.pow(Math.sin(Math.PI * t), 0.6) : Math.pow(1 - t, 0.8);
    // Ondulation ample + petites cassures anguleuses, nulles aux extrémités du tracé principal.
    const fade = rootHalf === undefined ? Math.min(1, env * 2) : Math.min(1, t * 4);
    const off = (wander(i) * width * 1.1 + (rnd() * 2 - 1) * width * 0.28) * fade;
    const end = i === 0 || i === pts.length - 1;
    center.push({ x: pts[i].x + n[i].x * (end ? 0 : off), y: pts[i].y + n[i].y * (end ? 0 : off) });
    const h = rootHalf === undefined ? (width / 2) * env * (0.7 + rnd() * 0.6) : rootHalf * env * (0.75 + rnd() * 0.5);
    half.push(end && rootHalf === undefined ? 0 : i === pts.length - 1 ? 0 : h);
  }
  return { center, half };
}

/** Ramification : courte fissure qui part de `root` dans la direction `angle`. */
function branch(root: P, angle: number, length: number, rootHalf: number, width: number, rnd: () => number): Crack {
  const segs = Math.max(3, Math.round(length / Math.max(3, width * 0.8)));
  const base: P[] = [root];
  let a = angle, x = root.x, y = root.y;
  for (let i = 0; i < segs; i++) {
    a += (rnd() - 0.5) * 0.6;
    x += Math.cos(a) * (length / segs);
    y += Math.sin(a) * (length / segs);
    base.push({ x, y });
  }
  return jagged(base, width * 0.6, rnd, rootHalf);
}

/** Dessine une faille : rebord clair, gouffre sombre, paroi éclairée, ramifications facultatives. */
export function drawFissure(g: Graphics, pts: P[], st: PathStyle): void {
  if (pts.length < 2 || polylineLength(pts) < 1) return;
  const rnd = mulberry32(seedOf(pts));
  const w = Math.max(2, st.width);
  const main = jagged(pts, w, rnd);
  const cracks: Crack[] = [main];

  if (st.branches) {
    const total = polylineLength(main.center);
    let next = w * (3 + rnd() * 4), dist = 0;
    for (let i = 1; i < main.center.length - 1; i++) {
      const a = main.center[i - 1], b = main.center[i];
      dist += Math.hypot(b.x - a.x, b.y - a.y);
      if (dist < next) continue;
      next = dist + w * (4 + rnd() * 6);
      const t = dist / total;
      if (t < 0.12 || t > 0.88 || main.half[i] < w * 0.15) continue;
      const dir = Math.atan2(main.center[i + 1].y - a.y, main.center[i + 1].x - a.x);
      const side = rnd() < 0.5 ? -1 : 1;
      const ang = dir + side * (0.5 + rnd() * 0.7);
      const len = w * (2.5 + rnd() * 4.5) * (0.5 + Math.sin(Math.PI * t) * 0.6);
      const br = branch(b, ang, len, main.half[i] * 0.55, w, rnd);
      cracks.push(br);
      // Petite brindille au bout d'une branche, de temps en temps.
      if (rnd() < 0.45 && br.center.length > 3) {
        const k = Math.floor(br.center.length * (0.4 + rnd() * 0.3));
        const p0 = br.center[k - 1], p1 = br.center[k];
        const d2 = Math.atan2(p1.y - p0.y, p1.x - p0.x) - side * (0.5 + rnd() * 0.6);
        cracks.push(branch(p1, d2, len * (0.35 + rnd() * 0.3), br.half[k] * 0.6, w * 0.7, rnd));
      }
    }
  }

  const color = st.color;
  for (const c of cracks) g.poly(outline(c, w * 0.16, w * 0.06)).fill({ color: RIM, alpha: 0.55 });
  for (const c of cracks) g.poly(outline(c)).fill({ color });
  // Paroi visible : teinte un peu plus claire que le fond de la faille.
  g.poly(wallBand(main)).fill({ color: 0x8a7866, alpha: 0.45 });
  for (const c of cracks.slice(1)) g.poly(wallBand(c)).fill({ color: 0x8a7866, alpha: 0.35 });
}
