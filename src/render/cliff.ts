import type { Graphics } from 'pixi.js';
import type { PathStyle } from '../doc/document';
import { polylineLength, type P } from '../geo/curve';

/**
 * Falaise « peinte » : une bande de terre translucide accolée au tracé (côté bas de la carte par défaut),
 * bords fondus, halo clair, fissures effilées partant du rebord et épines sur le pied.
 * La texture du sol reste visible au travers.
 */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(pts: P[]): number {
  let h = 2166136261;
  const mix = (v: number) => { h = Math.imul(h ^ Math.round(v), 16777619); };
  mix(pts.length); mix(pts[0].x); mix(pts[0].y);
  const last = pts[pts.length - 1];
  mix(last.x); mix(last.y);
  return h >>> 0;
}

function resample(pts: P[], step: number): P[] {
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
  const tail = out[out.length - 1];
  if (Math.hypot(last.x - tail.x, last.y - tail.y) > step * 0.3) out.push(last);
  else out[out.length - 1] = last;
  return out;
}

function smoothNoise(n: number, k: number, rnd: () => number): (i: number) => number {
  const knots = Array.from({ length: Math.ceil(n / k) + 2 }, () => rnd() * 2 - 1);
  return (i) => {
    const f = i / k, j = Math.floor(f), u = (1 - Math.cos((f - j) * Math.PI)) / 2;
    return knots[j] * (1 - u) + knots[j + 1] * u;
  };
}

const hex = (c: string) => parseInt(c.replace('#', ''), 16);
function shade(color: number, f: number): number {
  const r = (color >> 16) & 255, g = (color >> 8) & 255, b = color & 255;
  const m = (v: number) => Math.max(0, Math.min(255, Math.round(f >= 1 ? v + (255 - v) * (f - 1) : v * f)));
  return (m(r) << 16) | (m(g) << 8) | m(b);
}

/** Normales lissées sur une fenêtre (évite les replis de la bande dans les virages serrés). */
function smoothNormals(pts: P[], closed: boolean, win: number): P[] {
  const n = pts.length;
  const raw = pts.map((_, i) => {
    const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
  });
  return raw.map((_, i) => {
    let x = 0, y = 0;
    for (let k = -win; k <= win; k++) {
      const j = closed ? (i + k + n) % n : Math.min(n - 1, Math.max(0, i + k));
      const w = 1 - Math.abs(k) / (win + 1);
      x += raw[j].x * w; y += raw[j].y * w;
    }
    const l = Math.hypot(x, y) || 1;
    return { x: x / l, y: y / l };
  });
}

export function drawCliff(g: Graphics, pts: P[], st: PathStyle, closed: boolean): void {
  if (pts.length < 2 || polylineLength(pts) < 1) return;
  const rnd = mulberry32(seedOf(pts));
  const W = Math.max(4, st.width); // largeur de la bande
  const step = Math.max(2, W * 0.08);
  const top = resample(pts, step);
  if (closed && top.length > 2 && Math.hypot(top[0].x - top[top.length - 1].x, top[0].y - top[top.length - 1].y) < step * 0.5) top.pop();
  const n = top.length;
  if (n < 2) return;
  const nrm = smoothNormals(top, closed, Math.max(2, Math.round(W / step / 2)));

  // Côté de la bande : vers le bas de la carte en moyenne (tracé fermé : vers l'extérieur), inversable.
  let side: number;
  if (closed) {
    let area = 0;
    for (let i = 0; i < n; i++) { const p = top[i], q = top[(i + 1) % n]; area += p.x * q.y - q.x * p.y; }
    side = area > 0 ? -1 : 1; // sens horaire à l'écran : la normale (−dy, dx) pointe vers l'intérieur
  } else {
    let sy = 0;
    for (const v of nrm) sy += v.y;
    side = sy >= 0 ? 1 : -1;
  }
  if (st.flip) side = -side;
  const N = nrm.map((v) => ({ x: v.x * side, y: v.y * side }));

  // Largeur variable ; aux extrémités d'un tracé ouvert, la bande s'amincit jusqu'à rien.
  const wide = smoothNoise(n, 7, rnd);
  const total = polylineLength(top) || 1;
  const depth: number[] = [];
  let dist = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) dist += Math.hypot(top[i].x - top[i - 1].x, top[i].y - top[i - 1].y);
    let ramp = 1;
    if (!closed) ramp = Math.sqrt(Math.min(1, Math.min(dist, total - dist) / (W * 1.5)));
    depth.push(W * (0.78 + wide(i) * 0.2 + (rnd() - 0.5) * 0.06) * ramp);
  }

  const at = (i: number, d: number): P => ({ x: top[i].x + N[i].x * d, y: top[i].y + N[i].y * d });
  /** Contour fermé entre deux lignes parallèles au rebord (anneau relié par un pont pour un tracé fermé). */
  const strip = (a: P[], b: P[]): number[] => {
    const ring = closed ? [...a, a[0], b[0], ...b.slice().reverse()] : [...a, ...b.slice().reverse()];
    return ring.flatMap((p) => [p.x, p.y]);
  };
  /** Bande entre le rebord (reculé de `back`) et le pied (avancé de `grow`), fraction `f` de la profondeur. */
  const band = (grow: number, back: number, f = 1): number[] =>
    strip(top.map((_, i) => at(i, -back)), top.map((_, i) => at(i, depth[i] * f + grow)));

  const base = hex(st.color);
  const dark = shade(base, 0.55);
  const glow = 0xf3e6c0;

  // 1) Halo clair tout autour (bords doux).
  for (let k = 4; k >= 1; k--) g.poly(band(W * 0.07 * k, W * 0.05 * k)).fill({ color: glow, alpha: 0.06 });

  // 2) Corps translucide : couches empilées, plus denses près du rebord.
  for (let k = 0; k < 4; k++) g.poly(band(-W * 0.04 * k, -W * 0.02 * k, 1 - k * 0.13)).fill({ color: base, alpha: 0.22 });
  g.poly(band(0, 0, 0.4)).fill({ color: dark, alpha: 0.28 });

  // 3) Grain : petites taches sombres et claires dans la bande.
  const specks = Math.round((total / W) * 18);
  for (let s = 0; s < specks; s++) {
    const i = Math.floor(rnd() * n), d = depth[i] * (0.05 + rnd() * 0.85);
    const p = at(i, d), r = W * (0.01 + rnd() * 0.03);
    g.circle(p.x, p.y, r).fill({ color: rnd() < 0.7 ? dark : shade(base, 1.35), alpha: 0.18 + rnd() * 0.15 });
  }

  // 4) Fissures effilées partant du rebord, en direction du pied (certaines dépassent en épine).
  const thorn = (i: number, from: number, len: number, lean: number, w0: number, alpha: number) => {
    const tx = -N[i].y, ty = N[i].x; // tangente
    const dx = N[i].x + tx * lean, dy = N[i].y + ty * lean;
    const l = Math.hypot(dx, dy) || 1;
    const ux = dx / l, uy = dy / l;
    const s = at(i, from);
    const segs = 4;
    const left: P[] = [], right: P[] = [];
    let x = s.x, y = s.y;
    for (let k = 0; k <= segs; k++) {
      const w = w0 * (1 - k / segs) ** 1.2;
      left.push({ x: x - uy * w, y: y + ux * w });
      right.push({ x: x + uy * w, y: y - ux * w });
      x += ux * (len / segs) + (rnd() - 0.5) * W * 0.05;
      y += uy * (len / segs) + (rnd() - 0.5) * W * 0.05;
    }
    g.poly([...left, ...right.reverse()].flatMap((p) => [p.x, p.y])).fill({ color: dark, alpha });
  };
  let next = W * rnd() * 0.5;
  dist = 0;
  for (let i = 1; i < n - 1; i++) {
    dist += Math.hypot(top[i].x - top[i - 1].x, top[i].y - top[i - 1].y);
    if (dist < next || depth[i] < W * 0.3) continue;
    next = dist + W * (0.22 + rnd() * 0.45);
    const len = depth[i] * (0.5 + rnd() * 0.7);
    thorn(i, 0, len, (rnd() - 0.5) * 0.7, W * (0.035 + rnd() * 0.045), 0.65 + rnd() * 0.25);
    // épine latérale sur le pied, de temps en temps
    if (rnd() < 0.4) thorn(i, depth[i] * 0.8, W * (0.18 + rnd() * 0.3), (rnd() < 0.5 ? -1 : 1) * (0.8 + rnd() * 0.8), W * 0.035, 0.6);
  }

  // 5) Rebord : trait sombre d'épaisseur irrégulière, plus un liseré clair juste au-dessus.
  const edgeW = smoothNoise(n, 5, rnd);
  const lip = (off: number, thick: (i: number) => number): number[] =>
    strip(top.map((_, i) => at(i, off)), top.map((_, i) => at(i, off + thick(i))));
  g.poly(lip(-W * 0.06, () => W * 0.05)).fill({ color: glow, alpha: 0.35 });
  g.poly(lip(-W * 0.015, (i) => W * (0.05 + Math.max(0, edgeW(i)) * 0.07) * Math.min(1, depth[i] / (W * 0.4)))).fill({ color: dark, alpha: 0.8 });
}
