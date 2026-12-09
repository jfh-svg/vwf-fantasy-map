/** Bruit de valeur 2D déterministe (même position → même valeur), dans [-1, 1]. */
function hash(ix: number, iy: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

/** Bruit fractal : grandes baies et caps → criques → petits détails rocheux. Environ dans [-1, 1]. */
export function fbm(x: number, y: number): number {
  return (
    (valueNoise(x / 700, y / 700) - 0.5) * 1.0 +
    (valueNoise(x / 230 + 17.3, y / 230 - 4.1) - 0.5) * 0.7 +
    (valueNoise(x / 75 - 9.7, y / 75 + 3.3) - 0.5) * 0.4 +
    (valueNoise(x / 24 + 5.1, y / 24 - 7.7) - 0.5) * 0.2
  );
}
