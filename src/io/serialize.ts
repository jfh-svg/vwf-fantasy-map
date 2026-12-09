import { createLayer, defaultLabelStyle, defaultLandStyle, type Layer, type MapDocument } from '../doc/document';

export const FILE_FORMAT = 'designer-de-map';
export const FILE_VERSION = 1;

/** Contenu d'un fichier .carte : la carte + ses masques de textures (PNG en base64). */
export interface MapFile {
  format: typeof FILE_FORMAT;
  version: number;
  savedAt: string;
  document: MapDocument;
  masks: { layerId: string; textureId: string; png: string }[];
}

export interface LoadedMap {
  doc: MapDocument;
  masks: { layerId: string; textureId: string; blob: Blob }[];
}

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

const dataUrlToBlob = async (url: string) => (await fetch(url)).blob();

export async function serializeMap(doc: MapDocument, masks: { layerId: string; textureId: string; blob: Blob }[]): Promise<Blob> {
  const file: MapFile = {
    format: FILE_FORMAT,
    version: FILE_VERSION,
    savedAt: new Date().toISOString(),
    document: doc,
    masks: await Promise.all(masks.map(async (m) => ({ layerId: m.layerId, textureId: m.textureId, png: await blobToDataUrl(m.blob) }))),
  };
  return new Blob([JSON.stringify(file)], { type: 'application/json' });
}

export async function parseMap(text: string): Promise<LoadedMap> {
  let raw: Partial<MapFile>;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Ce fichier n'est pas une carte valide (JSON illisible).");
  }
  if (raw.format !== FILE_FORMAT || !raw.document) throw new Error("Ce fichier n'est pas une carte VWF Fantasy Map.");
  if ((raw.version ?? 0) > FILE_VERSION) throw new Error('Cette carte a été créée par une version plus récente du logiciel.');
  const doc = normalizeDocument(raw.document);
  const masks = await Promise.all(
    (raw.masks ?? []).map(async (m) => ({ layerId: m.layerId, textureId: m.textureId, blob: await dataUrlToBlob(m.png) })),
  );
  return { doc, masks };
}

/** Complète les champs manquants (fichiers d'anciennes versions) pour éviter les plantages. */
export function normalizeDocument(d: MapDocument): MapDocument {
  if (!Number.isFinite(d.width) || !Number.isFinite(d.height) || !Array.isArray(d.layers)) {
    throw new Error('Carte incomplète : dimensions ou calques manquants.');
  }
  const scale = Math.max(d.width, d.height) / 8192;
  d.layers = d.layers.map((l): Layer => {
    const base = createLayer(l.kind ?? 'stamps', l.name ?? 'Calque', scale);
    const layer: Layer = { ...base, ...l, stamps: l.stamps ?? [], labels: l.labels ?? [], paths: l.paths ?? [] };
    // Ancien réglage des ombres de contact (actif par défaut à l'époque) : abandonné, l'option est désormais désactivée par défaut.
    delete (layer as { shadows?: unknown }).shadows;
    if (layer.kind === 'land') {
      layer.land = { rings: l.land?.rings ?? [], style: { ...defaultLandStyle(scale), ...l.land?.style } };
    }
    layer.labels = layer.labels.map((lb) => ({ ...lb, style: { ...defaultLabelStyle(scale), ...lb.style } }));
    return layer;
  });
  d.overlay = Object.assign({ src: null, name: '', opacity: 0.5, visible: true }, d.overlay);
  return d;
}
