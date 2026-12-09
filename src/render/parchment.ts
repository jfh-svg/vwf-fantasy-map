/** Génère procéduralement les textures du fond parchemin (aucun fichier image requis). */

export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bruit de valeur périodique : la texture se répète sans raccord visible. */
export function periodicNoise(size: number, period: number, rand: () => number): Float32Array {
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const out = new Float32Array(size * size);
  const cell = size / period;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const gy = y / cell;
    const y0 = Math.floor(gy) % period;
    const y1 = (y0 + 1) % period;
    const ty = smooth(gy - Math.floor(gy));
    for (let x = 0; x < size; x++) {
      const gx = x / cell;
      const x0 = Math.floor(gx) % period;
      const x1 = (x0 + 1) % period;
      const tx = smooth(gx - Math.floor(gx));
      const a = grid[y0 * period + x0], b = grid[y0 * period + x1];
      const c = grid[y1 * period + x0], d = grid[y1 * period + x1];
      out[y * size + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}

export function createParchmentCanvas(size = 1024, seed = 1337): HTMLCanvasElement {
  const rand = mulberry32(seed);
  // Octaves : grandes taches → grain fin.
  const octaves: [number, number][] = [[4, 0.35], [8, 0.25], [16, 0.18], [64, 0.12], [256, 0.1]];
  const layers = octaves.map(([p]) => periodicNoise(size, p, rand));

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const light = [238, 224, 190];
  const dark = [196, 168, 122];

  for (let i = 0; i < size * size; i++) {
    let n = 0;
    for (let o = 0; o < octaves.length; o++) n += layers[o][i] * octaves[o][1];
    n = Math.min(1, Math.max(0, (n - 0.5) * 1.8 + 0.5));
    const grain = (rand() - 0.5) * 10;
    const p = i * 4;
    img.data[p] = light[0] + (dark[0] - light[0]) * n + grain;
    img.data[p + 1] = light[1] + (dark[1] - light[1]) * n + grain;
    img.data[p + 2] = light[2] + (dark[2] - light[2]) * n + grain;
    img.data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Assombrissement doux des bords, étiré sur toute la carte. */
export function createVignetteCanvas(size = 512): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, size * 0.3, c, c, size * 0.75);
  g.addColorStop(0, 'rgba(90, 60, 25, 0)');
  g.addColorStop(1, 'rgba(90, 60, 25, 0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

/**
 * Grain fin raccordable, neutre en moyenne : points sombres et clairs semi-transparents, modulés par
 * des taches moyennes. Posé par-dessus les aplats (terre, mer), il casse l'aspect lisse « aérographe ».
 */
export function createGrainCanvas(size = 512, seed = 4242): HTMLCanvasElement {
  const rand = mulberry32(seed);
  const mid = periodicNoise(size, 16, rand);
  const fine = periodicNoise(size, 128, rand);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = (rand() - 0.5) * 0.9 + (fine[i] - 0.5) * 0.7 + (mid[i] - 0.5) * 0.5;
    const dark = v < 0;
    const a = Math.min(1, Math.abs(v)) * (dark ? 0.55 : 0.4);
    const c = dark ? [45, 32, 18] : [255, 250, 235];
    img.data[i * 4] = c[0];
    img.data[i * 4 + 1] = c[1];
    img.data[i * 4 + 2] = c[2];
    img.data[i * 4 + 3] = Math.round(a * 255);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Nuages et reflets de la mer, raccordables : grandes masses claires et éclairées, creux plus sombres entre elles.
 * Étirée sur une large zone, elle donne à l'eau du volume (au lieu d'un aplat ou d'un marbrage).
 */
export function createSeaCloudCanvas(size = 1024, seed = 9091): HTMLCanvasElement {
  const rand = mulberry32(seed);
  const octaves: [number, number][] = [[3, 0.42], [6, 0.26], [12, 0.16], [24, 0.1], [64, 0.06]];
  const layers = octaves.map(([p]) => periodicNoise(size, p, rand));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    let n = 0;
    for (let o = 0; o < octaves.length; o++) n += layers[o][i] * octaves[o][1];
    const v = Math.max(-1, Math.min(1, (n - 0.5) * 3.2)); // contraste : masses franches
    const light = v > 0;
    // Clair : blanc légèrement bleuté, plus dense au cœur des masses ; sombre : bleu nuit, plus discret.
    const a = light ? Math.pow(v, 1.4) * 0.75 : Math.pow(-v, 1.2) * 0.45;
    const c = light ? [236, 246, 255] : [6, 22, 44];
    img.data[i * 4] = c[0];
    img.data[i * 4 + 1] = c[1];
    img.data[i * 4 + 2] = c[2];
    img.data[i * 4 + 3] = Math.round(a * 255);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
