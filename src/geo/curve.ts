export interface P { x: number; y: number }

/** Courbe de Catmull-Rom centripète passant par tous les points (pas de boucles parasites). */
export function smoothCurve(points: P[], closed: boolean, step = 12): P[] {
  const n = points.length;
  if (n < 3) return points.slice();
  const get = (i: number): P => {
    if (closed) return points[((i % n) + n) % n];
    if (i < 0) return { x: 2 * points[0].x - points[1].x, y: 2 * points[0].y - points[1].y };
    if (i >= n) return { x: 2 * points[n - 1].x - points[n - 2].x, y: 2 * points[n - 1].y - points[n - 2].y };
    return points[i];
  };
  const out: P[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    const d = (a: P, b: P) => Math.max(1e-4, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const samples = Math.max(2, Math.ceil(len / step));
    for (let k = 0; k < samples; k++) {
      const t = t1 + ((t2 - t1) * k) / samples;
      const lerp = (a: P, b: P, ta: number, tb: number): P => {
        const w = (t - ta) / (tb - ta);
        return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w };
      };
      const a1 = lerp(p0, p1, t0, t1), a2 = lerp(p1, p2, t1, t2), a3 = lerp(p2, p3, t2, t3);
      const b1 = lerp(a1, a2, t0, t2), b2 = lerp(a2, a3, t1, t3);
      out.push(lerp(b1, b2, t1, t2));
    }
  }
  out.push(closed ? { ...points[0] } : { ...points[n - 1] });
  return out;
}

export function polylineLength(pts: P[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return l;
}

/** Découpe une polyligne en tirets selon un motif de longueurs [trait, espace, …]. */
export function dashPolyline(pts: P[], pattern: number[]): P[][] {
  if (!pattern.length || pattern.every((v) => v <= 0)) return [pts];
  const out: P[][] = [];
  let idx = 0, remaining = pattern[0], on = true;
  let current: P[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    let a = pts[i - 1];
    const b = pts[i];
    let seg = Math.hypot(b.x - a.x, b.y - a.y);
    while (seg > 0) {
      if (seg < remaining) {
        remaining -= seg;
        if (on) current.push(b);
        seg = 0;
      } else {
        const t = remaining / seg;
        const m = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        if (on) { current.push(m); out.push(current); }
        current = [m];
        seg -= remaining;
        a = m;
        on = !on;
        idx = (idx + 1) % pattern.length;
        remaining = Math.max(0.01, pattern[idx]);
      }
    }
  }
  if (on && current.length > 1) out.push(current);
  return out;
}

/** Polygone d'un trait dont l'épaisseur varie de `w0` (début) à `w1` (fin). */
export function taperPolygon(pts: P[], w0: number, w1: number): number[] {
  const total = polylineLength(pts) || 1;
  const left: P[] = [], right: P[] = [];
  let dist = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) dist += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    const half = (w0 + (w1 - w0) * Math.sqrt(dist / total)) / 2;
    left.push({ x: pts[i].x + nx * half, y: pts[i].y + ny * half });
    right.push({ x: pts[i].x - nx * half, y: pts[i].y - ny * half });
  }
  return [...left, ...right.reverse()].flatMap((p) => [p.x, p.y]);
}

export function distToSegment(p: P, a: P, b: P): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function distToPolyline(p: P, pts: P[]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) best = Math.min(best, distToSegment(p, pts[i - 1], pts[i]));
  return pts.length === 1 ? Math.hypot(p.x - pts[0].x, p.y - pts[0].y) : best;
}

/** Simplification de Ramer-Douglas-Peucker (tracés à main levée). */
export function simplify(pts: P[], eps: number): P[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let maxD = 0, idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = distToSegment(pts[i], pts[s], pts[e]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps && idx > 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Point situé à mi-longueur de la ligne. */
export function midpoint(pts: P[]): P {
  const half = polylineLength(pts) / 2;
  let d = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (d + seg >= half) {
      const k = (half - d) / (seg || 1);
      return { x: Math.round(pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k), y: Math.round(pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k) };
    }
    d += seg;
  }
  return { x: Math.round(pts[0].x), y: Math.round(pts[0].y) };
}
