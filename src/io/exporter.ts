import { RenderTexture, type Application } from 'pixi.js';
import type { MapDocument } from '../doc/document';
import type { MapRenderer } from '../render/renderer';

export interface ExportOptions {
  /** 1 = taille réelle de la carte. */
  scale: number;
  format: 'png' | 'jpeg';
  includeOverlay: boolean;
  /** Zone de la carte à rendre (pixels de carte) ; toute la carte par défaut. */
  region?: { x: number; y: number; width: number; height: number };
  /** Qualité JPEG (0–1). */
  quality?: number;
}

/** Limites des canvas des navigateurs (Chrome / Edge). */
export const MAX_SIDE = 32767;
export const MAX_AREA = 268_435_456;
const TILE = 2048;

export function exportSize(doc: MapDocument, scale: number, region?: ExportOptions['region']): { width: number; height: number; ok: boolean } {
  const width = Math.max(1, Math.round((region?.width ?? doc.width) * scale));
  const height = Math.max(1, Math.round((region?.height ?? doc.height) * scale));
  return { width, height, ok: width <= MAX_SIDE && height <= MAX_SIDE && width * height <= MAX_AREA };
}

/**
 * Rend la carte en image, par tuiles de 2048 px (la carte graphique ne sait pas rendre 16K d'un coup),
 * puis assemble les tuiles dans une seule image.
 */
export async function exportMap(
  app: Application,
  renderer: MapRenderer,
  doc: MapDocument,
  opts: ExportOptions,
  onProgress: (done: number, total: number) => void,
): Promise<Blob> {
  const { width, height, ok } = exportSize(doc, opts.scale, opts.region);
  const ox = (opts.region?.x ?? 0) * opts.scale, oy = (opts.region?.y ?? 0) * opts.scale;
  if (!ok) throw new Error(`Image trop grande pour le navigateur (${width} × ${height}). Choisis une taille plus petite.`);
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('Mémoire insuffisante pour créer une image de cette taille.');

  const world = renderer.world;
  const saved = { x: world.x, y: world.y, scale: world.scale.x };
  const restoreVisibility = renderer.prepareExport(opts.includeOverlay);
  app.ticker.stop();
  const rt = RenderTexture.create({ width: TILE, height: TILE });
  const cols = Math.ceil(width / TILE), rows = Math.ceil(height / TILE);
  try {
    world.scale.set(opts.scale);
    let done = 0;
    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        world.position.set(-ox - tx * TILE, -oy - ty * TILE);
        app.renderer.render({ container: world, target: rt, clear: true, clearColor: [0, 0, 0, 0] });
        const tile = app.renderer.extract.canvas(rt) as HTMLCanvasElement;
        ctx.drawImage(tile, tx * TILE, ty * TILE);
        onProgress(++done, cols * rows);
        await new Promise((r) => setTimeout(r)); // laisse l'interface respirer (barre de progression)
      }
    }
  } finally {
    world.position.set(saved.x, saved.y);
    world.scale.set(saved.scale);
    restoreVisibility();
    rt.destroy(true);
    app.ticker.start();
  }

  const mime = opts.format === 'png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob | null>((r) => out.toBlob(r, mime, opts.quality ?? 0.92));
  out.width = out.height = 0; // libère la mémoire tout de suite
  if (!blob) throw new Error("L'encodage de l'image a échoué (mémoire insuffisante ?).");
  return blob;
}
