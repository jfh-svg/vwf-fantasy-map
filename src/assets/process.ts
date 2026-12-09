/** Couleur de remplissage : teinte moyenne du parchemin. */
const FILL = [217, 197, 156];

/**
 * Dessin au trait (quelques teintes) ou illustration peinte (des dizaines de teintes) ?
 * Mesuré sur les assets fournis : 1 teinte pour les dessins au trait, plus de 100 pour les illustrations.
 */
function isLineArt(d: Uint8ClampedArray): boolean {
  const tints = new Set<number>();
  for (let p = 0; p < d.length; p += 4) {
    if (d[p + 3] < 200) continue;
    tints.add(((d[p] >> 5) << 6) | ((d[p + 1] >> 5) << 3) | (d[p + 2] >> 5));
    if (tints.size > 16) return false;
  }
  return true;
}

/**
 * Remplit l'intérieur des dessins au trait (zones transparentes non reliées au bord de l'image),
 * pour qu'un élément masque ce qui est dessous au lieu de laisser voir à travers.
 */
export function fillInterior(canvas: HTMLCanvasElement): void {
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  if (!isLineArt(d)) return; // illustration peinte : ses trous (arche, anneau…) sont de vrais vides
  const outside = new Uint8Array(w * h);
  const stack: number[] = [];
  const isOpen = (i: number) => d[i * 4 + 3] < 128;
  const push = (i: number) => { if (!outside[i] && isOpen(i)) { outside[i] = 1; stack.push(i); } };

  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }

  for (let i = 0; i < w * h; i++) {
    if (outside[i]) continue;
    const p = i * 4;
    const a = d[p + 3] / 255;
    // Le trait est posé « par-dessus » la couleur de fond.
    d[p] = d[p] * a + FILL[0] * (1 - a);
    d[p + 1] = d[p + 1] * a + FILL[1] * (1 - a);
    d[p + 2] = d[p + 2] * a + FILL[2] * (1 - a);
    d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
