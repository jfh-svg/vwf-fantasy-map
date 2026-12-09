import type { Label } from '../doc/document';
import { smoothCurve, type P } from '../geo/curve';

export const labelFont = (st: Label['style']) =>
  `${st.italic ? 'italic ' : ''}${st.bold ? 700 : 400} ${st.size}px "${st.font}", Georgia, serif`;

const MAX_CANVAS = 8192;

/**
 * Dessine un texte sur un canvas, à l'échelle 1 pixel de carte = 1 pixel de canvas.
 * Les lettres sont placées une à une, sur une ligne droite ou un arc de cercle.
 * Le texte est centré dans le canvas : le centre du canvas correspond à (label.x, label.y).
 */
export function drawLabel(label: Label): HTMLCanvasElement {
  const st = label.style;
  const text = st.uppercase ? label.text.toLocaleUpperCase('fr') : label.text;
  const chars = [...(text || ' ')];
  const font = labelFont(st);

  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = font;
  const widths = chars.map((c) => measure.measureText(c).width);
  const m = measure.measureText('HÉgjq');
  const ascent = m.actualBoundingBoxAscent || st.size * 0.8;
  const descent = m.actualBoundingBoxDescent || st.size * 0.25;
  const spacing = st.letterSpacing * st.size;
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);

  // Position et angle du centre de chaque lettre.
  const along = label.path && label.path.length >= 2 ? alongPath(label.path) : null;
  const angle = (st.curve * Math.PI) / 180;
  const radius = Math.abs(angle) > 1e-3 ? total / angle : 0;
  let s = -total / 2;
  const glyphs = chars.map((c, i) => {
    const mid = s + widths[i] / 2;
    s += widths[i] + spacing;
    if (along) return { c, w: widths[i], ...along(mid) };
    if (!radius) return { c, w: widths[i], x: mid, y: 0, rot: 0 };
    const theta = mid / radius;
    return { c, w: widths[i], x: radius * Math.sin(theta), y: radius * (1 - Math.cos(theta)), rot: theta };
  });

  // Boîte englobante (coins de chaque lettre, halo compris).
  const pad = st.haloWidth + 4;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const half = (ascent + descent) / 2;
  for (const g of glyphs) {
    const cos = Math.cos(g.rot), sin = Math.sin(g.rot);
    for (const [cx, cy] of [[-g.w / 2, -half], [g.w / 2, -half], [g.w / 2, half], [-g.w / 2, half]]) {
      const x = g.x + cx * cos - cy * sin, y = g.y + cx * sin + cy * cos;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  // Canvas centré sur l'origine du texte (symétrique) pour que l'ancre reste stable quand on modifie la courbure.
  const hw = Math.max(Math.abs(minX), Math.abs(maxX)) + pad;
  const hh = Math.max(Math.abs(minY), Math.abs(maxY)) + pad;
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(MAX_CANVAS, Math.ceil(hw * 2));
  canvas.height = Math.min(MAX_CANVAS, Math.ceil(hh * 2));
  const ctx = canvas.getContext('2d')!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const baseline = (ascent - descent) / 2; // centre vertical de la lettre sur la ligne

  const pass = (fn: (g: (typeof glyphs)[number]) => void) => {
    for (const g of glyphs) {
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.rot);
      fn(g);
      ctx.restore();
    }
  };
  if (st.haloWidth > 0) {
    ctx.strokeStyle = st.haloColor;
    ctx.lineWidth = st.haloWidth * 2;
    ctx.lineJoin = 'round';
    pass((g) => ctx.strokeText(g.c, 0, baseline));
  }
  ctx.fillStyle = st.color;
  pass((g) => ctx.fillText(g.c, 0, baseline));
  return canvas;
}

/**
 * Texte sur tracé : renvoie, pour une distance comptée depuis le milieu de la courbe, la position et l'angle.
 * La courbe est parcourue de gauche à droite (texte jamais à l'envers) ; au-delà des bouts, elle se prolonge en ligne droite.
 */
function alongPath(raw: P[]): (d: number) => { x: number; y: number; rot: number } {
  let pts = raw.length >= 3 ? smoothCurve(raw, false, 6) : raw.slice();
  if (pts[pts.length - 1].x < pts[0].x) pts = pts.reverse();
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const L = cum[cum.length - 1] || 1;
  return (d: number) => {
    const t = L / 2 + d;
    let i = 1;
    while (i < pts.length - 1 && cum[i] < t) i++;
    const a = pts[i - 1], b = pts[i];
    const seg = cum[i] - cum[i - 1] || 1;
    const k = (t - cum[i - 1]) / seg; // < 0 ou > 1 hors de la courbe : prolongement
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, rot: Math.atan2(b.y - a.y, b.x - a.x) };
  };
}
