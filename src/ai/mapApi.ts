import type { Application } from 'pixi.js';
import type { AssetEntry, AssetLibrary } from '../assets/library';
import {
  applySeaPreset, canRandomFlip, createDocument, createLayer, defaultLabelStyle, LABEL_PRESETS, labelPreset, LAYER_KINDS, MAX_MAP_SIZE, MIN_MAP_SIZE, newId, PATH_PRESETS, SEA_PRESETS,
  type Label, type LabelStyle, type LandStyle, type Layer, type LayerKind, type MapDocument, type MapPath, type PathStyle, type Stamp,
} from '../doc/document';
import { addItemsCommand, moveItemsToLayerCommand, removeItemsCommand, type ItemKind } from '../doc/items';
import { setLandCommand, setLandStyleCommand } from '../doc/land';
import { addLayerCommand } from '../doc/layers';
import { stampLayerForCategory } from '../doc/stampLayers';
import { batchCommand, type Command, type Store } from '../doc/store';
import type { EditorState } from '../editor';
import { distToPolyline, midpoint, smoothCurve, type P } from '../geo/curve';
import { fbm } from '../geo/noise';
import { applyShape, brushShape, lassoShape, ringsToPaths } from '../geo/land';
import type { FileManager } from '../io/fileManager';
import { exportMap } from '../io/exporter';
import { maskStore } from '../paint/maskStore';
import { TINT_DEFAULT_COLORS, type TintMode } from '../editor';
import { TINT_LABELS } from '../tools/tintTool';
import { textureDef, TEXTURES } from '../paint/textures';
import { mulberry32 } from '../render/parchment';
import type { MapRenderer } from '../render/renderer';
import type { Viewport } from '../render/viewport';
import { FillRule, union, area as pathArea, type Paths64 } from 'clipper2-ts';

/** Ce qu'une commande renvoie à l'IA : un texte, et éventuellement une image (JPEG en base64). */
export interface ApiResult {
  text: string;
  image?: string;
}

export interface MapApiContext {
  store: Store;
  editor: EditorState;
  library: AssetLibrary;
  renderer: MapRenderer;
  app: Application;
  files: FileManager;
  viewport: Viewport;
}

type Pt = [number, number];
type Args = Record<string, any>;

/** Erreur destinée à l'IA : le message doit l'aider à corriger son appel. */
class ApiError extends Error {}

const toP = (p: Pt): P => {
  if (!Array.isArray(p) || p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
    throw new ApiError(`Point invalide : ${JSON.stringify(p)} (attendu [x, y]).`);
  }
  return { x: p[0], y: p[1] };
};
const toPts = (pts: Pt[], min: number, what: string): P[] => {
  if (!Array.isArray(pts) || pts.length < min) throw new ApiError(`${what} : au moins ${min} points [x, y] sont nécessaires.`);
  return pts.map(toP);
};
const round = (n: number) => Math.round(n);

/**
 * Méandres : fait serpenter une ligne ouverte entre ses points (rivières). Les deux bouts restent en place ;
 * longueur d'onde et amplitude varient le long du cours. amount 0–1 ; w = épaisseur du tracé.
 */
function meander(pts: P[], amount: number, w: number, rand: () => number): P[] {
  const line = smoothCurve(pts, false, Math.max(4, w * 0.5));
  let len = 0;
  for (let i = 1; i < line.length; i++) len += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y);
  if (len < w * 10) return pts;
  const lambda = clamp(len / 9, w * 10, w * 45); // longueur d'onde des grands méandres
  const amp = amount * lambda * 0.45;
  const step = lambda / 16;
  // Trois ondulations mêlées (grandes boucles, petites sinuosités, lente dérive) : un cours irrégulier, pas un ressort.
  const p1 = rand() * 6.28, p2 = rand() * 6.28, p3 = rand() * 6.28;
  const out: P[] = [];
  let d = 0, acc = 0;
  for (let i = 0; i < line.length; i++) {
    const sl = i ? Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y) : 0;
    d += sl;
    acc += sl;
    if (i > 0 && i < line.length - 1 && acc < step) continue;
    acc = 0;
    const t = d / len;
    const env = Math.min(1, t * 6, (1 - t) * 6); // bouts fixes
    const wave = Math.sin((d / lambda) * 6.28 + p1) * 0.6
      + Math.sin((d / (lambda * 0.43)) * 6.28 + p2) * 0.28
      + Math.sin((d / (lambda * 2.6)) * 6.28 + p3) * 0.55;
    const a = amp * env * wave;
    const prev = line[Math.max(0, i - 1)], next = line[Math.min(line.length - 1, i + 1)];
    const tx = next.x - prev.x, ty = next.y - prev.y, tl = Math.hypot(tx, ty) || 1;
    out.push({ x: line[i].x - (ty / tl) * a, y: line[i].y + (tx / tl) * a });
  }
  return out;
}

/** Position (0 au premier point, 1 au dernier) du point de la ligne le plus proche de p, en longueur parcourue. */
function lineParam(p: P, pts: P[]): number {
  let best = Infinity, bestAt = 0, acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    const u = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len))) : 0;
    const d = Math.hypot(a.x + dx * u - p.x, a.y + dy * u - p.y);
    if (d < best) { best = d; bestAt = acc + u * len; }
    acc += len;
  }
  return acc ? bestAt / acc : 0;
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function pointInPolygon(p: P, poly: P[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Point dans la terre (règle pair-impair : les trous comme les lacs sont respectés). */
function pointInRings(x: number, y: number, rings: number[][]): boolean {
  let inside = false;
  for (const r of rings) {
    const n = r.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = r[2 * i], ay = r[2 * i + 1], bx = r[2 * j], by = r[2 * j + 1];
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
  }
  return inside;
}

/** Bruit lisse 1D périodique (pour onduler un contour fermé sans raccord visible). */
function loopNoise(rand: () => number, octaves: number): (t: number) => number {
  const waves: { f: number; a: number; ph: number }[] = [];
  for (let o = 0; o < octaves; o++) {
    const base = 3 * Math.pow(2.1, o);
    for (let k = 0; k < 2; k++) waves.push({ f: Math.round(base * (0.7 + rand() * 0.6)), a: Math.pow(0.52, o) * (0.6 + rand() * 0.4), ph: rand() * Math.PI * 2 });
  }
  const norm = waves.reduce((s, w) => s + w.a, 0) / 1.6;
  return (t) => waves.reduce((s, w) => s + w.a * Math.sin(t * Math.PI * 2 * w.f + w.ph), 0) / norm;
}

/** Ré-échantillonne un contour fermé à pas régulier. */
function resampleClosed(pts: P[], step: number): P[] {
  const out: P[] = [];
  const n = pts.length;
  let carry = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let d = carry;
    while (d < len) {
      out.push({ x: a.x + ((b.x - a.x) * d) / len, y: a.y + ((b.y - a.y) * d) / len });
      d += step;
    }
    carry = d - len;
  }
  return out;
}

/** Déforme un contour fermé le long de ses normales pour lui donner un aspect naturel. */
function wobbleRing(ring: P[], amplitude: number, rand: () => number): P[] {
  let perimeter = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    perimeter += Math.hypot(b.x - a.x, b.y - a.y);
  }
  const pts = resampleClosed(ring, Math.max(4, perimeter / 900));
  const noise = loopNoise(rand, Math.max(2, Math.min(6, Math.round(Math.log2(perimeter / 200)))));
  const n = pts.length;
  return pts.map((p, i) => {
    const prev = pts[(i - 1 + n) % n], next = pts[(i + 1) % n];
    let nx = next.y - prev.y, ny = -(next.x - prev.x);
    const l = Math.hypot(nx, ny) || 1;
    nx /= l; ny /= l;
    const d = noise(i / n) * amplitude;
    return { x: p.x + nx * d, y: p.y + ny * d };
  });
}

const pathsToPts = (paths: Paths64): P[][] => paths.map((p) => p.map((q) => ({ x: q.x, y: q.y })));

const LAND_STYLE_KEYS: (keyof LandStyle)[] = ['seaColor', 'seaOpacity', 'coastColor', 'coastWidth', 'roughness', 'waveCount', 'waveSpacing', 'innerShade', 'shallow', 'shallowColor', 'shallowWidth', 'seaClouds', 'grain', 'grid', 'rhumb'];

/**
 * Les commandes que l'IA peut appeler pour construire une carte.
 * Chaque appel est une seule étape d'historique (Ctrl+Z annule tout l'appel).
 */
export class MapApi {
  constructor(private c: MapApiContext) {}

  private get doc(): MapDocument { return this.c.store.doc; }
  /** Facteur de taille : 1 pour une carte de 8192 px de côté. */
  private get scale(): number { return Math.max(this.doc.width, this.doc.height) / 8192; }

  async call(tool: string, args: Args = {}): Promise<ApiResult> {
    const fn = (this as unknown as Record<string, (a: Args) => ApiResult | Promise<ApiResult>>)[`tool_${tool}`];
    if (typeof fn !== 'function') throw new ApiError(`Commande inconnue : ${tool}`);
    return fn.call(this, args ?? {});
  }

  private exec(cmd: Command, message: string): void {
    this.c.store.execute({ ...cmd, label: `IA · ${cmd.label}`, apply: cmd.apply, revert: cmd.revert });
    this.c.editor.notify(`IA : ${message}`);
  }

  // ---------- Calques ----------

  private findLayer(ref: string): Layer {
    const q = ref.trim().toLowerCase();
    const layer = this.doc.layers.find((l) => l.id === ref) ?? this.doc.layers.find((l) => l.name.trim().toLowerCase() === q);
    if (!layer) throw new ApiError(`Calque introuvable : « ${ref} ». Calques : ${this.doc.layers.map((l) => `« ${l.name} »`).join(', ')}.`);
    return layer;
  }

  /** Calque cible : celui demandé, sinon le premier du bon type (pour les tampons : selon la catégorie). */
  private targetLayer(ref: string | undefined, kind: LayerKind, category?: string): Layer {
    let layer: Layer | undefined;
    if (ref) {
      layer = this.findLayer(ref);
      if (layer.kind !== kind) {
        throw new ApiError(`Le calque « ${layer.name} » est de type « ${LAYER_KINDS[layer.kind].label} », il faut un calque « ${LAYER_KINDS[kind].label} ».`);
      }
    } else {
      layer = (category ? stampLayerForCategory(this.doc, category) : undefined)
        ?? this.doc.layers.find((l) => l.kind === kind && !l.locked)
        ?? this.doc.layers.find((l) => l.kind === kind);
      if (!layer) throw new ApiError(`Aucun calque « ${LAYER_KINDS[kind].label} » : crée-en un avec add_layer (kind "${kind}").`);
    }
    if (layer.locked) throw new ApiError(`Le calque « ${layer.name} » est verrouillé par l'utilisateur : ne le modifie pas, ou demande-lui de le déverrouiller.`);
    return layer;
  }

  private landRings(): number[][] {
    return this.doc.layers.filter((l) => l.land && l.visible).flatMap((l) => l.land!.rings);
  }

  // ---------- Lecture ----------

  tool_get_map(a: Args): ApiResult {
    const d = this.doc;
    const lines: string[] = [];
    const file = this.c.files.fileName ?? 'carte non enregistrée';
    lines.push(`Carte ${d.width} × ${d.height} px (${file}${this.c.files.dirty ? ', modifications non enregistrées' : ''}).`);
    lines.push('Repère : x vers la droite, y vers le bas, origine en haut à gauche, unités = pixels de carte.');
    lines.push(`Croquis à décalquer : ${d.overlay.src ? `« ${d.overlay.name} »${d.overlay.visible ? '' : ' (masqué)'} — visible avec view(overlay: true)` : 'aucun'}.`);
    lines.push('', 'Calques (du bas vers le haut) :');
    for (const l of d.layers) {
      const flags = [l.visible ? '' : 'masqué', l.locked ? 'VERROUILLÉ' : ''].filter(Boolean).join(', ');
      let info = '';
      if (l.land) {
        const rings = ringsToPaths(l.land.rings);
        const surface = rings.reduce((s, p) => s + pathArea(p), 0);
        const masks = maskStore.forLayer(l.id).map((m) => m.textureId);
        info = `${l.land.rings.length} contours, terre ≈ ${Math.round((Math.abs(surface) / (d.width * d.height)) * 100)} % de la carte` +
          (masks.length ? `, textures peintes : ${masks.join(', ')}` : '');
      } else if (l.kind === 'stamps') {
        const byAsset = new Map<string, number>();
        for (const s of l.stamps) byAsset.set(s.asset, (byAsset.get(s.asset) ?? 0) + 1);
        info = `${l.stamps.length} tampons` + (byAsset.size ? ` (${[...byAsset].map(([k, n]) => `${this.c.library.get(k)?.name ?? k} ×${n}`).join(', ')})` : '');
      } else if (l.kind === 'paths') info = `${l.paths.length} tracés`;
      else if (l.kind === 'tint') {
        const masks = maskStore.tintMasks(l.id).map((m) => m.textureId.replace('tint-', ''));
        info = masks.length ? `peint : ${masks.join(', ')}` : 'vide';
      }
      else info = `${l.labels.length} textes`;
      lines.push(`- « ${l.name} » [${l.kind}, id ${l.id}]${flags ? ` (${flags})` : ''} : ${info}`);
    }

    const labels = d.layers.flatMap((l) => l.labels.map((lb) => ({ l, lb })));
    if (labels.length) {
      lines.push('', 'Textes :');
      for (const { l, lb } of labels) lines.push(`- « ${lb.text} » id ${lb.id} en (${round(lb.x)}, ${round(lb.y)}), taille ${lb.style.size} — calque « ${l.name} »`);
    }
    const paths = d.layers.flatMap((l) => l.paths.map((p) => ({ l, p })));
    if (paths.length) {
      lines.push('', 'Tracés :');
      for (const { l, p } of paths) {
        const s = p.points[0], e = p.points.at(-1)!;
        lines.push(`- id ${p.id} [${pathType(p.style)}] : ${p.points.length} points de (${round(s.x)}, ${round(s.y)}) à (${round(e.x)}, ${round(e.y)}), couleur ${p.style.color}, épaisseur ${p.style.width}${p.closed ? ', fermé' : ''} — calque « ${l.name} »`);
      }
    }
    if (a.stamps) {
      lines.push('', 'Tampons :');
      let n = 0;
      for (const l of d.layers) for (const s of l.stamps) {
        if (++n > 600) break;
        lines.push(`- ${s.id} ${this.c.library.get(s.asset)?.name ?? s.asset} (${round(s.x)}, ${round(s.y)}) taille ${round(s.size)} — « ${l.name} »`);
      }
      if (n > 600) lines.push('… (liste tronquée)');
    }
    return { text: lines.join('\n') };
  }

  private filterAssets(a: Args): AssetEntry[] {
    const q = String(a.search ?? '').trim().toLowerCase();
    const cat = String(a.category ?? '').trim().toLowerCase();
    return this.c.library.entries.filter((e) =>
      (!cat || e.category.toLowerCase() === cat) &&
      (!q || e.name.toLowerCase().includes(q) || e.category.toLowerCase().includes(q)) &&
      (!a.source || e.source === a.source));
  }

  tool_list_assets(a: Args): ApiResult {
    const lib = this.c.library;
    const cats = new Map<string, number>();
    for (const e of lib.entries) cats.set(`${e.source === 'folder' ? 'dossier utilisateur' : 'intégré'} › ${e.category}`, (cats.get(`${e.source === 'folder' ? 'dossier utilisateur' : 'intégré'} › ${e.category}`) ?? 0) + 1);
    const lines = ['Catégories :', ...[...cats].map(([c, n]) => `- ${c} (${n})`)];
    if (lib.folderState !== 'ready') lines.push(lib.folderState === 'needs-permission'
      ? "(Le dossier d'assets de l'utilisateur attend une autorisation : il doit cliquer sur « Reconnecter » dans l'éditeur.)"
      : "(Aucun dossier d'assets utilisateur connecté.)");
    if (a.category || a.search || a.source) {
      const list = this.filterAssets(a);
      lines.push('', `${list.length} assets :`);
      for (const e of list.slice(0, 400)) lines.push(`- ${e.key}  (${e.name}, ${e.category}${e.source === 'folder' ? ', utilisateur' : ''})`);
      if (list.length > 400) lines.push('… (affine avec category ou search)');
    } else {
      lines.push('', 'Précise category ou search pour lister les assets ; view_assets les montre en image.');
    }
    return { text: lines.join('\n') };
  }

  async tool_view_assets(a: Args): Promise<ApiResult> {
    const all = this.filterAssets(a);
    if (Array.isArray(a.keys) && a.keys.length) all.splice(0, all.length, ...a.keys.map((k: string) => this.resolveAsset(k)));
    const page = Math.max(0, Math.floor(a.page ?? 0));
    const PER = 48, COLS = 8, CELL = 128, LABEL = 22;
    const list = all.slice(page * PER, page * PER + PER);
    if (!list.length) throw new ApiError(all.length ? 'Page vide.' : 'Aucun asset ne correspond.');
    const rows = Math.ceil(list.length / COLS);
    const canvas = document.createElement('canvas');
    canvas.width = COLS * CELL;
    canvas.height = rows * (CELL + LABEL);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#eadcb8';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const images = await Promise.all(list.map((e) => new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = e.url;
    })));
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    list.forEach((e, i) => {
      const x = (i % COLS) * CELL, y = Math.floor(i / COLS) * (CELL + LABEL);
      const img = images[i];
      if (img) {
        const k = Math.min((CELL - 12) / img.naturalWidth, (CELL - 12) / img.naturalHeight);
        const w = img.naturalWidth * k, h = img.naturalHeight * k;
        ctx.drawImage(img, x + (CELL - w) / 2, y + (CELL - h) / 2, w, h);
      }
      ctx.fillStyle = '#2b1d0e';
      ctx.fillText(`${page * PER + i + 1}. ${e.name}`.slice(0, 20), x + CELL / 2, y + CELL + 15, CELL - 4);
      ctx.strokeStyle = 'rgba(0,0,0,.15)';
      ctx.strokeRect(x + 0.5, y + 0.5, CELL - 1, CELL + LABEL - 1);
    });
    const text = [`Assets ${page * PER + 1}–${page * PER + list.length} sur ${all.length}${all.length > (page + 1) * PER ? ` (page suivante : page ${page + 1})` : ''} :`,
      ...list.map((e, i) => `${page * PER + i + 1}. ${e.key}`)].join('\n');
    return { text, image: await canvasToBase64(canvas, 0.85) };
  }

  /** Aperçu de la carte (ou d'une zone), avec une grille de coordonnées pour se repérer. */
  async tool_view(a: Args): Promise<ApiResult> {
    const d = this.doc;
    const r = a.region;
    const region = r ? {
      x: clamp(round(r.x), 0, d.width - 1), y: clamp(round(r.y), 0, d.height - 1),
      width: 0, height: 0,
    } : { x: 0, y: 0, width: d.width, height: d.height };
    if (r) {
      region.width = clamp(round(r.width), 16, d.width - region.x);
      region.height = clamp(round(r.height), 16, d.height - region.y);
    }
    // Les textes dont la police est encore en chargement ne sont pas encore dessinés : on l'attend.
    await document.fonts.ready;
    await new Promise((r) => setTimeout(r, 30));
    const size = clamp(round(a.size ?? 1024), 256, 1568);
    const scale = Math.min(4, size / Math.max(region.width, region.height));
    const blob = await exportMap(this.c.app, this.c.renderer, d, { scale, format: 'png', includeOverlay: !!a.overlay, region }, () => {});
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    if (a.grid !== false) drawGrid(ctx, region, scale);
    return {
      text: `Vue de (${region.x}, ${region.y}) à (${region.x + region.width}, ${region.y + region.height}), image ${canvas.width} × ${canvas.height} px (1 px d'image = ${Math.round((1 / scale) * 100) / 100} px de carte).`,
      image: await canvasToBase64(canvas, 0.85),
    };
  }

  // ---------- Carte ----------

  tool_new_map(a: Args): ApiResult {
    const w = clamp(round(a.width ?? 8192), MIN_MAP_SIZE, MAX_MAP_SIZE), h = clamp(round(a.height ?? 8192), MIN_MAP_SIZE, MAX_MAP_SIZE);
    const hasContent = this.doc.layers.some((l) => l.stamps.length || l.labels.length || l.paths.length || l.land?.rings.length);
    if (hasContent && !confirm(`L'IA veut créer une nouvelle carte de ${w} × ${h} px.\nLa carte actuelle sera fermée${this.c.files.dirty ? ' et ses modifications non enregistrées seront perdues' : ''}. Continuer ?`)) {
      throw new ApiError("L'utilisateur a refusé de fermer la carte actuelle.");
    }
    maskStore.clear();
    this.c.store.replace(createDocument(w, h));
    this.c.files.detach();
    this.c.viewport.fit();
    this.c.editor.notify(`IA : nouvelle carte ${w} × ${h}`);
    return { text: `Nouvelle carte ${w} × ${h} px créée.\n\n${this.tool_get_map({}).text}` };
  }

  tool_add_layer(a: Args): ApiResult {
    const kind = a.kind as LayerKind;
    if (!LAYER_KINDS[kind]) throw new ApiError(`kind doit être land, stamps, paths, text ou tint.`);
    const layer = createLayer(kind, String(a.name || LAYER_KINDS[kind].label), this.scale);
    let index = this.doc.layers.length;
    if (a.above) index = this.doc.layers.indexOf(this.findLayer(a.above)) + 1;
    else if (a.below) index = this.doc.layers.indexOf(this.findLayer(a.below));
    this.exec(addLayerCommand(layer, index), `calque « ${layer.name} »`);
    return { text: `Calque « ${layer.name} » ajouté (id ${layer.id}, position ${index} depuis le bas).` };
  }

  tool_clear_layer(a: Args): ApiResult {
    const layer = this.findLayer(String(a.layer ?? ''));
    if (layer.locked) throw new ApiError(`Le calque « ${layer.name} » est verrouillé.`);
    const cmds: Command[] = [];
    const ids = [...layer.stamps, ...layer.labels, ...layer.paths].map((i) => i.id);
    if (ids.length) cmds.push(removeItemsCommand(this.doc, layer.id, ids));
    if (layer.land?.rings.length) cmds.push(setLandCommand('Effacer la terre', layer.id, layer.land.rings, []));
    if (!cmds.length) return { text: `Le calque « ${layer.name} » est déjà vide.` };
    this.exec(batchCommand(`Vider « ${layer.name} »`, cmds), `calque « ${layer.name} » vidé`);
    return { text: `Calque « ${layer.name} » vidé (${ids.length} éléments${layer.land ? ', terre effacée ; les textures peintes restent' : ''}).` };
  }

  tool_undo(a: Args): ApiResult {
    const n = clamp(round(a.steps ?? 1), 1, 50);
    const undone: string[] = [];
    for (let i = 0; i < n && this.c.store.canUndo; i++) {
      undone.push(this.c.store.undoLabel ?? '?');
      this.c.store.undo();
    }
    return { text: undone.length ? `Annulé : ${undone.join(' ; ')}` : 'Rien à annuler.' };
  }

  // ---------- Terre et mer ----------

  tool_land(a: Args): ApiResult {
    const mode: 'add' | 'remove' = a.mode === 'remove' ? 'remove' : 'add';
    const layer = this.targetLayer(a.layer, 'land');
    const rand = mulberry32(round(a.seed ?? Math.random() * 1e9));
    const wobble = clamp(a.wobble ?? 0.35, 0, 1);
    let shape: Paths64;
    let size: number; // taille caractéristique (pour l'amplitude des irrégularités)
    if (a.polygon) {
      const pts = toPts(a.polygon, 3, 'polygon');
      const smooth = a.smooth === false ? pts : smoothCurve(pts, true, 16 * this.scale);
      shape = lassoShape(smooth);
      size = Math.sqrt(Math.abs(shape.reduce((s, p) => s + pathArea(p), 0)));
    } else if (a.circle) {
      const { x, y, radius } = a.circle;
      if (![x, y, radius].every(Number.isFinite) || radius <= 0) throw new ApiError('circle : { x, y, radius } attendus.');
      const pts: P[] = [];
      for (let i = 0; i < 96; i++) pts.push({ x: x + Math.cos((i / 96) * Math.PI * 2) * radius, y: y + Math.sin((i / 96) * Math.PI * 2) * radius });
      shape = lassoShape(pts);
      size = radius * 1.8;
    } else if (a.brush) {
      const pts = toPts(a.brush.points, 1, 'brush.points');
      const radius = Number(a.brush.radius);
      if (!(radius > 0)) throw new ApiError('brush.radius doit être positif.');
      shape = brushShape(pts.length >= 3 ? smoothCurve(pts, false, 16 * this.scale) : pts, radius);
      size = radius * 2;
    } else if (a.islets) {
      shape = this.isletShapes(a.islets, layer.land!.rings, wobble, rand);
      size = 0; // irrégularités déjà appliquées îlot par îlot
    } else {
      throw new ApiError('Donne polygon, circle, brush ou islets.');
    }
    if (!shape.length) throw new ApiError('Forme vide (points alignés ?).');
    if (wobble > 0 && size > 0) {
      const rings = pathsToPts(shape).map((r) => wobbleRing(r, wobble * size * 0.16, rand));
      shape = union(rings.map((r) => r.map((p) => ({ x: round(p.x), y: round(p.y) }))), FillRule.NonZero);
    }
    const before = layer.land!.rings;
    const after = applyShape(before, shape, mode);
    this.exec(setLandCommand(mode === 'add' ? 'Ajouter de la terre' : 'Creuser la mer', layer.id, before, after), mode === 'add' ? 'terre ajoutée' : 'mer creusée');
    const surface = Math.abs(ringsToPaths(after).reduce((s, p) => s + pathArea(p), 0));
    return { text: `${mode === 'add' ? 'Terre ajoutée' : 'Mer creusée'} sur « ${layer.name} » : ${after.length} contours, terre ≈ ${Math.round((surface / (this.doc.width * this.doc.height)) * 100)} % de la carte.` };
  }

  /**
   * Archipel : petites îles et rochers semés dans une zone de mer (polygon ou circle), sans toucher la terre
   * existante ni se chevaucher. Beaucoup de petits, quelques plus gros ; chacun a son contour irrégulier.
   */
  private isletShapes(o: Args, rings: number[][], wobble: number, rand: () => number): Paths64 {
    let inside: (p: P) => boolean;
    let box: { x0: number; y0: number; x1: number; y1: number };
    if (o.polygon) {
      const poly = toPts(o.polygon, 3, 'islets.polygon');
      inside = (p) => pointInPolygon(p, poly);
      box = { x0: Math.min(...poly.map((p) => p.x)), y0: Math.min(...poly.map((p) => p.y)), x1: Math.max(...poly.map((p) => p.x)), y1: Math.max(...poly.map((p) => p.y)) };
    } else if (o.circle) {
      const { x, y, radius } = o.circle;
      if (![x, y, radius].every(Number.isFinite) || radius <= 0) throw new ApiError('islets.circle : { x, y, radius } attendus.');
      inside = (p) => Math.hypot(p.x - x, p.y - y) <= radius;
      box = { x0: x - radius, y0: y - radius, x1: x + radius, y1: y + radius };
    } else {
      throw new ApiError('islets : donne une zone, polygon ou circle.');
    }
    const minR = Math.max(4, Number(o.minRadius ?? 18 * this.scale));
    const maxR = Math.max(minR, Number(o.maxRadius ?? 140 * this.scale));
    const count = clamp(round(o.count ?? 25), 1, 400);
    const placed: { x: number; y: number; r: number }[] = [];
    const inSea = (x: number, y: number) => !pointInRings(x, y, rings);
    for (let tries = 0; tries < count * 60 && placed.length < count; tries++) {
      const r = minR + (maxR - minR) * rand() ** 2.2; // surtout des petits
      const c = { x: box.x0 + rand() * (box.x1 - box.x0), y: box.y0 + rand() * (box.y1 - box.y0) };
      if (!inside(c) || !inSea(c.x, c.y)) continue;
      // Garde un chenal autour : pas collé à la terre ni à un autre îlot.
      let ok = true;
      for (let k = 0; k < 10 && ok; k++) {
        const a = (k / 10) * Math.PI * 2;
        ok = inSea(c.x + Math.cos(a) * r * 1.8, c.y + Math.sin(a) * r * 1.8);
      }
      if (!ok || placed.some((q) => Math.hypot(q.x - c.x, q.y - c.y) < (q.r + r) * 1.25)) continue;
      placed.push({ ...c, r });
    }
    if (!placed.length) throw new ApiError('islets : aucune place libre en mer dans cette zone.');
    const blobs = placed.map(({ x, y, r }) => {
      // Ovale irrégulier, orienté au hasard, puis contour bosselé.
      const n = 28, ax = r * (0.75 + rand() * 0.5), ay = r * (0.6 + rand() * 0.4), rot = rand() * Math.PI;
      const ring: P[] = [];
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        const px = Math.cos(t) * ax, py = Math.sin(t) * ay;
        ring.push({ x: x + px * Math.cos(rot) - py * Math.sin(rot), y: y + px * Math.sin(rot) + py * Math.cos(rot) });
      }
      return wobbleRing(ring, Math.max(0.15, wobble) * r * 0.45, rand).map((p) => ({ x: round(p.x), y: round(p.y) }));
    });
    return union(blobs, FillRule.NonZero);
  }

  tool_land_style(a: Args): ApiResult {
    const layer = this.targetLayer(a.layer, 'land');
    const before = layer.land!.style;
    let after = { ...before };
    if (a.preset !== undefined) {
      if (!SEA_PRESETS[a.preset]) throw new ApiError(`preset inconnu : ${a.preset}. Disponibles : ${Object.keys(SEA_PRESETS).join(", ")}.`);
      after = applySeaPreset(after, a.preset, this.scale);
    }
    for (const k of LAND_STYLE_KEYS) if (a[k] !== undefined) (after as Record<string, unknown>)[k] = a[k];
    this.exec(setLandStyleCommand('Style terre & mer', layer.id, before, after), 'style terre & mer');
    return { text: `Style mis à jour : ${JSON.stringify(after)}` };
  }

  tool_paint(a: Args): ApiResult {
    const def = textureDef(String(a.texture));
    if (!def) throw new ApiError(`Texture inconnue : ${a.texture}. Disponibles : ${TEXTURES.map((t) => `${t.id} (${t.label}, ${t.domain === 'sea' ? 'mer' : 'terre'})`).join(', ')}.`);
    const layer = this.targetLayer(a.layer, 'land');
    const radius = clamp(Number(a.radius ?? 400 * this.scale), 8, 4000);
    const opts = { radius, hardness: clamp(a.hardness ?? 0.35, 0, 1), strength: clamp(a.strength ?? 0.8, 0.02, 1), erase: !!a.erase };
    const dabs = this.brushDabs(a, radius);
    maskStore.beginStroke();
    for (const p of dabs) maskStore.dab(layer.id, def.id, this.doc.width, this.doc.height, p.x, p.y, p.w === undefined ? opts : { ...opts, strength: opts.strength * p.w });
    const cmd = maskStore.endStroke(opts.erase ? `Effacer ${def.label}` : `Peindre ${def.label}`);
    if (cmd) this.exec(cmd, `${opts.erase ? 'effacé' : 'peint'} : ${def.label}`);
    return { text: `${opts.erase ? 'Effacé' : 'Peint'} « ${def.label} » (${dabs.length} touches de rayon ${round(radius)}).` };
  }

  /** Touches de pinceau le long de traits (strokes) ou remplissant un polygone. */
  private brushDabs(a: Args, radius: number): (P & { w?: number })[] {
    const dabs: (P & { w?: number })[] = [];
    for (const stroke of (a.strokes ?? []) as Pt[][]) {
      const pts = toPts(stroke, 1, 'strokes');
      const line = pts.length >= 3 ? smoothCurve(pts, false, radius * 0.3) : pts;
      dabs.push(line[0]);
      for (let i = 1; i < line.length; i++) {
        const p = line[i - 1], q = line[i], len = Math.hypot(q.x - p.x, q.y - p.y);
        const n = Math.ceil(len / (radius * 0.3));
        for (let k = 1; k <= n; k++) dabs.push({ x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n });
      }
    }
    if (a.polygon) {
      const poly = toPts(a.polygon, 3, 'polygon');
      const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
      let step = radius * 0.6;
      const box = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
      step = Math.max(step, Math.sqrt(box / 2500)); // borne le nombre de touches
      // Bord fondu : la force monte de 0 au bord du polygone à pleine force à « feather » vers l'intérieur (transition douce).
      const feather = Math.max(0, Number(a.feather ?? radius * 2));
      for (let y = Math.min(...ys); y <= Math.max(...ys); y += step) {
        for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) {
          if (!pointInPolygon({ x, y }, poly)) continue;
          // Bruit : la lisière avance et recule (golfes de l'une dans l'autre) au lieu de suivre le polygone.
          const e = feather > 0 ? clamp(distToPolyline({ x, y }, [...poly, poly[0]]) / feather + fbm(x * 0.6, y * 0.6) * 0.9, 0, 1) : 1;
          // Au cube : les touches se chevauchent et s'additionnent, la lisière resterait sinon trop courte.
          const w = (e * e * (3 - 2 * e)) ** 3;
          if (w > 0.03) dabs.push({ x, y, w });
        }
      }
    }
    if (!dabs.length) throw new ApiError('Donne strokes (liste de tracés [[x, y], …]) ou polygon.');
    if (dabs.length > 6000) throw new ApiError(`Trop de touches de pinceau (${dabs.length}) : augmente radius ou découpe en plusieurs appels.`);
    return dabs;
  }

  tool_tint(a: Args): ApiResult {
    const mode = String(a.mode ?? 'shadow') as TintMode;
    const channel = ({ shadow: 'tint-shadow', light: 'tint-light', glow: 'tint-glow' } as const)[mode];
    if (!channel) throw new ApiError('mode : shadow (ombre), light (lumière) ou glow (lueur).');
    const layer = this.targetLayer(a.layer, 'tint');
    const radius = clamp(Number(a.radius ?? 600 * this.scale), 8, 4000);
    let color = TINT_DEFAULT_COLORS[mode];
    if (a.color !== undefined) {
      const m = /^#?([0-9a-f]{6})$/i.exec(String(a.color));
      if (!m) throw new ApiError('color : couleur « #rrggbb ».');
      color = parseInt(m[1], 16);
    }
    // strength = opacité visée du résultat ; les touches se recouvrent (~3 à 4 fois), d'où l'intensité par touche.
    const target = clamp(a.strength ?? 0.25, 0.02, 1);
    const opts = { radius, hardness: clamp(a.hardness ?? 0, 0, 1), strength: 1 - Math.pow(1 - target, 0.3), erase: !!a.erase, color };
    const dabs = this.brushDabs(a, radius);
    maskStore.beginStroke();
    for (const p of dabs) maskStore.tintDab(layer.id, channel, this.doc.width, this.doc.height, p.x, p.y, p.w === undefined ? opts : { ...opts, strength: opts.strength * p.w });
    const label = opts.erase ? 'Effacer lumière & ombre' : `Peindre : ${TINT_LABELS[mode].toLowerCase()}`;
    const cmd = maskStore.endStroke(label);
    if (cmd) this.exec(cmd, label);
    return { text: `${label} sur « ${layer.name} » (${dabs.length} touches de rayon ${round(radius)}).` };
  }

  // ---------- Tampons ----------

  private resolveAsset(ref: string): AssetEntry {
    const lib = this.c.library;
    const exact = lib.get(ref);
    if (exact) return exact;
    const q = String(ref).trim().toLowerCase();
    const byName = lib.entries.filter((e) => e.name.toLowerCase() === q);
    if (byName.length) return byName.find((e) => e.source === 'folder') ?? byName[0];
    const close = lib.entries.filter((e) => e.name.toLowerCase().includes(q) || e.key.toLowerCase().includes(q)).slice(0, 12);
    throw new ApiError(`Asset introuvable : « ${ref} ».${close.length ? ` Proches : ${close.map((e) => e.key).join(', ')}` : ' Utilise list_assets / view_assets.'}`);
  }

  private defaultStampSize(): number {
    return round(280 * this.scale);
  }

  tool_place_stamps(a: Args): ApiResult {
    const items: Args[] = Array.isArray(a.items) ? a.items : [];
    if (!items.length) throw new ApiError('items : liste de { asset?, x, y, size?, rotation?, flipX? }.');
    const groups = new Map<string, Stamp[]>();
    let layerName = '';
    for (const it of items) {
      const asset = this.resolveAsset(it.asset ?? a.asset);
      const layer = this.targetLayer(it.layer ?? a.layer, 'stamps', asset.category);
      layerName = layer.name;
      if (!Number.isFinite(it.x) || !Number.isFinite(it.y)) throw new ApiError(`Position manquante pour ${asset.name}.`);
      const stamp: Stamp = {
        id: newId(), asset: asset.key, x: round(it.x), y: round(it.y),
        size: round(clamp(it.size ?? a.size ?? this.defaultStampSize(), 4, 8000)),
        rotation: Number(it.rotation ?? 0), flipX: !!it.flipX,
      };
      groups.set(layer.id, [...(groups.get(layer.id) ?? []), stamp]);
    }
    const cmds = [...groups].map(([id, stamps]) => addItemsCommand(id, 'stamps', stamps));
    const count = items.length;
    this.exec(batchCommand(`Poser ${count} tampon${count > 1 ? 's' : ''}`, cmds), `${count} tampon(s) posé(s)`);
    const ids = [...groups.values()].flat().map((s) => s.id);
    return { text: `${count} tampon(s) posé(s)${groups.size === 1 ? ` sur « ${layerName} »` : ''}. ids : ${ids.join(', ')}` };
  }

  tool_scatter_stamps(a: Args): ApiResult {
    const assets: AssetEntry[] = (Array.isArray(a.assets) ? a.assets : [a.assets]).filter(Boolean).map((k: string) => this.resolveAsset(k));
    if (!assets.length) throw new ApiError('assets : au moins un asset.');
    const layer = this.targetLayer(a.layer, 'stamps', assets[0].category);
    const size = clamp(Number(a.size ?? this.defaultStampSize()), 4, 8000);
    const jitter = clamp(a.sizeJitter ?? 0.25, 0, 0.9);
    const spacing = Math.max(2, Number(a.spacing ?? size * 0.55));
    const terrain: 'land' | 'sea' | 'any' = a.terrain ?? 'land';
    const rand = mulberry32(round(a.seed ?? Math.random() * 1e9));
    const rings = this.landRings();

    // Zone : polygone, cercle ou bande le long d'une ligne (chaîne de montagnes, lisière…).
    let inside: (p: P) => boolean;
    let box: { x0: number; y0: number; x1: number; y1: number };
    /** Facteur de taille selon la position (chaîne qui s'effile aux deux bouts). */
    let sizeAt: (p: P) => number = () => 1;
    if (a.polygon) {
      const poly = toPts(a.polygon, 3, 'polygon');
      inside = (p) => pointInPolygon(p, poly);
      box = { x0: Math.min(...poly.map((p) => p.x)), y0: Math.min(...poly.map((p) => p.y)), x1: Math.max(...poly.map((p) => p.x)), y1: Math.max(...poly.map((p) => p.y)) };
    } else if (a.circle) {
      const { x, y, radius } = a.circle;
      inside = (p) => Math.hypot(p.x - x, p.y - y) <= radius;
      box = { x0: x - radius, y0: y - radius, x1: x + radius, y1: y + radius };
    } else if (a.line) {
      const raw = toPts(a.line.points, 2, 'line.points');
      const pts = raw.length >= 3 ? smoothCurve(raw, false, 24 * this.scale) : raw;
      const half = Number(a.line.width ?? size * 1.5) / 2;
      inside = (p) => distToPolyline(p, pts) <= half;
      if (a.line.taper !== false && pts.length >= 2) {
        const tMin = clamp(Number(a.line.taperMin ?? 0.5), 0.1, 1);
        sizeAt = (p) => tMin + (1 - tMin) * Math.sin(Math.PI * lineParam(p, pts));
      }
      box = { x0: Math.min(...pts.map((p) => p.x)) - half, y0: Math.min(...pts.map((p) => p.y)) - half, x1: Math.max(...pts.map((p) => p.x)) + half, y1: Math.max(...pts.map((p) => p.y)) + half };
    } else {
      throw new ApiError('Donne une zone : polygon, circle ou line { points, width }.');
    }
    box = { x0: Math.max(0, box.x0), y0: Math.max(0, box.y0), x1: Math.min(this.doc.width, box.x1), y1: Math.min(this.doc.height, box.y1) };
    if (box.x1 <= box.x0 || box.y1 <= box.y0) throw new ApiError('La zone est en dehors de la carte.');

    // Grille d'accélération pour la distance minimale (tirage de Poisson approché).
    const cell = spacing;
    const grid = new Map<string, P[]>();
    const keyOf = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
    const addToGrid = (p: P) => { const k = keyOf(p.x, p.y); grid.set(k, [...(grid.get(k) ?? []), p]); };
    const tooClose = (p: P, d: number) => {
      const cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell), r = Math.ceil(d / cell);
      for (let gx = cx - r; gx <= cx + r; gx++) for (let gy = cy - r; gy <= cy + r; gy++) {
        for (const q of grid.get(`${gx},${gy}`) ?? []) if (Math.hypot(q.x - p.x, q.y - p.y) < d) return true;
      }
      return false;
    };
    if (a.avoidExisting !== false) for (const s of layer.stamps) addToGrid({ x: s.x, y: s.y });

    const target = a.count ? clamp(round(a.count), 1, 3000) : 3000;
    const attempts = Math.min(200000, target * 40);
    const stamps: Stamp[] = [];
    for (let i = 0; i < attempts && stamps.length < target; i++) {
      const p = { x: box.x0 + rand() * (box.x1 - box.x0), y: box.y0 + rand() * (box.y1 - box.y0) };
      if (!inside(p)) continue;
      if (terrain !== 'any' && pointInRings(p.x, p.y, rings) !== (terrain === 'land')) continue;
      if (tooClose(p, spacing)) continue;
      addToGrid(p);
      const asset = assets[Math.floor(rand() * assets.length)];
      stamps.push({
        id: newId(), asset: asset.key, x: round(p.x), y: round(p.y),
        size: Math.max(4, round(size * sizeAt(p) * (1 + (rand() * 2 - 1) * jitter))),
        rotation: a.rotationJitter ? round((rand() * 2 - 1) * a.rotationJitter) : 0,
        flipX: a.flip !== false && canRandomFlip(asset.key) && rand() < 0.5,
      });
    }
    if (!stamps.length) throw new ApiError(`Aucune place trouvée (zone trop petite, hors ${terrain === 'land' ? 'terre' : 'mer'}, ou déjà remplie).`);
    // Du haut vers le bas de la carte : les éléments plus bas passent devant (relief lisible).
    stamps.sort((s, t) => s.y - t.y);
    this.exec(addItemsCommand(layer.id, 'stamps', stamps, `Disperser ${stamps.length} tampons`), `${stamps.length} tampons dispersés`);
    return { text: `${stamps.length} tampons dispersés sur « ${layer.name} »${a.count && stamps.length < a.count ? ` (${a.count} demandés : la zone est pleine)` : ''}.` };
  }

  // ---------- Tracés et textes ----------

  tool_add_paths(a: Args): ApiResult {
    const list: Args[] = Array.isArray(a.paths) ? a.paths : [];
    if (!list.length) throw new ApiError('paths : liste de { points, preset?, … }.');
    const groups = new Map<string, MapPath[]>();
    for (const it of list) {
      const layer = this.targetLayer(it.layer ?? a.layer, 'paths');
      const preset = PATH_PRESETS[it.preset ?? 'road'];
      if (!preset) throw new ApiError(`preset inconnu : ${it.preset}. Choix : ${Object.keys(PATH_PRESETS).join(', ')}.`);
      const style: PathStyle = { ...structuredClone(preset.style), width: Math.max(1, round(preset.style.width * this.scale)) };
      for (const k of ['color', 'width', 'dash', 'taper', 'smooth', 'opacity', 'branches', 'cliff', 'fissure', 'flip', 'mist', 'carve'] as const) if (it[k] !== undefined) (style as unknown as Args)[k] = it[k];
      const closed = !!it.closed;
      let raw = toPts(it.points, closed ? 3 : 2, 'points');
      const amount = clamp(Number(it.meander ?? 0), 0, 1);
      if (amount > 0 && !closed) raw = meander(raw, amount, style.width, mulberry32(round(it.seed ?? Math.random() * 1e9)));
      const points = raw.map((p) => ({ x: round(p.x), y: round(p.y) }));
      groups.set(layer.id, [...(groups.get(layer.id) ?? []), { id: newId(), points, closed, style }]);
    }
    this.exec(batchCommand(`Tracer ${list.length} chemin(s)`, [...groups].map(([id, paths]) => addItemsCommand(id, 'paths', paths))), `${list.length} tracé(s)`);
    return { text: `${list.length} tracé(s) ajouté(s). ids : ${[...groups.values()].flat().map((p) => p.id).join(', ')}` };
  }

  tool_add_labels(a: Args): ApiResult {
    const list: Args[] = Array.isArray(a.labels) ? a.labels : [];
    if (!list.length) throw new ApiError('labels : liste de { text, x, y, preset?, … }.');
    const groups = new Map<string, Label[]>();
    for (const it of list) {
      if (!String(it.text ?? '').trim()) throw new ApiError('Texte vide.');
      if (it.path === undefined && (!Number.isFinite(it.x) || !Number.isFinite(it.y))) throw new ApiError(`Position (x, y) ou path manquant pour « ${it.text} ».`);
      const layer = this.targetLayer(it.layer ?? a.layer, 'text');
      const preset = it.preset ? labelPreset(it.preset, this.scale) : {};
      if (!preset) throw new ApiError(`preset inconnu : ${it.preset}. Choix : ${Object.keys(LABEL_PRESETS).join(', ')}.`);
      const style: LabelStyle = { ...defaultLabelStyle(this.scale), ...preset };
      for (const k of ['font', 'size', 'color', 'bold', 'italic', 'uppercase', 'letterSpacing', 'haloWidth', 'haloColor', 'curve', 'opacity'] as const) {
        if (it[k] !== undefined) (style as unknown as Args)[k] = it[k];
      }
      const label: Label = { id: newId(), text: String(it.text), x: round(it.x ?? 0), y: round(it.y ?? 0), rotation: Number(it.rotation ?? 0), style };
      if (it.path !== undefined) {
        // Texte sur tracé : ancré au milieu de la ligne, points relatifs.
        const pts = toPts(it.path, 2, 'path');
        const at = midpoint(pts);
        label.x = at.x;
        label.y = at.y;
        label.rotation = 0;
        label.path = pts.map((p) => ({ x: round(p.x - at.x), y: round(p.y - at.y) }));
      }
      groups.set(layer.id, [...(groups.get(layer.id) ?? []), label]);
    }
    this.exec(batchCommand(`Écrire ${list.length} texte(s)`, [...groups].map(([id, labels]) => addItemsCommand(id, 'labels', labels))), `${list.length} texte(s)`);
    return { text: `${list.length} texte(s) ajouté(s). ids : ${[...groups.values()].flat().map((l) => l.id).join(', ')}` };
  }

  tool_remove_items(a: Args): ApiResult {
    const ids = new Set<string>(Array.isArray(a.ids) ? a.ids : []);
    if (!ids.size) throw new ApiError('ids : liste des identifiants à supprimer (voir get_map).');
    const cmds: Command[] = [];
    let count = 0;
    for (const l of this.doc.layers) {
      const found = (['stamps', 'labels', 'paths'] as ItemKind[]).flatMap((k) => (l[k] as { id: string }[]).filter((i) => ids.has(i.id)).map((i) => i.id));
      if (!found.length) continue;
      if (l.locked) throw new ApiError(`Le calque « ${l.name} » est verrouillé.`);
      cmds.push(removeItemsCommand(this.doc, l.id, found));
      count += found.length;
    }
    if (!count) throw new ApiError('Aucun de ces ids trouvé.');
    this.exec(batchCommand(`Supprimer ${count} élément(s)`, cmds), `${count} élément(s) supprimé(s)`);
    return { text: `${count} élément(s) supprimé(s).` };
  }

  /**
   * Déplace des tampons, textes ou tracés vers un autre calque, sans les modifier :
   * par ids, ou par filtre (calque d'origine, type d'élément, type de tracé).
   */
  tool_move_items(a: Args): ApiResult {
    const to = this.findLayer(String(a.to ?? ''));
    if (to.locked) throw new ApiError(`Le calque « ${to.name} » est verrouillé.`);
    const ids = new Set<string>(Array.isArray(a.ids) ? a.ids : []);
    const from = a.from ? this.findLayer(String(a.from)) : null;
    const kinds = (a.kind ? [a.kind] : ['stamps', 'labels', 'paths']) as ItemKind[];
    if (a.kind && !['stamps', 'labels', 'paths'].includes(a.kind)) throw new ApiError('kind : stamps, labels ou paths.');
    const types = a.pathType ? (Array.isArray(a.pathType) ? a.pathType : [a.pathType]).map(String) : null;
    if (!ids.size && !from && !a.kind && !types) throw new ApiError('Donne ids, ou un filtre : from (calque d\'origine), kind, pathType.');

    const cmds: Command[] = [];
    let count = 0;
    for (const l of this.doc.layers) {
      if (l === to || (from && l !== from)) continue;
      const found: string[] = [];
      for (const k of types ? (['paths'] as ItemKind[]) : kinds) {
        for (const item of l[k] as (Stamp | Label | MapPath)[]) {
          if (ids.size && !ids.has(item.id)) continue;
          if (types && !types.includes(pathType((item as MapPath).style))) continue;
          found.push(item.id);
        }
      }
      if (!found.length) continue;
      if (l.locked) throw new ApiError(`Le calque « ${l.name} » est verrouillé.`);
      cmds.push(moveItemsToLayerCommand(this.doc, l.id, found, to.id));
      count += found.length;
    }
    if (!count) throw new ApiError('Aucun élément ne correspond (ou ils sont déjà dans ce calque).');
    this.exec(batchCommand(`Déplacer ${count} élément(s) vers « ${to.name} »`, cmds), `${count} élément(s) déplacé(s)`);
    return { text: `${count} élément(s) déplacé(s) vers « ${to.name} ».` };
  }
}

/** Type d'un tracé d'après son style (pour get_map et move_items). */
function pathType(st: PathStyle): string {
  if (st.mist) return st.cloud ? 'cloud' : 'mist';
  if (st.cliff) return 'cliff';
  if (st.fissure) return 'fissure';
  if (st.taper) return 'river';
  if (st.dash.length) return 'dashed';
  return 'line';
}

/** Grille de coordonnées (en pixels de carte) dessinée sur l'aperçu. */
function drawGrid(ctx: CanvasRenderingContext2D, region: { x: number; y: number; width: number; height: number }, scale: number): void {
  const span = Math.max(region.width, region.height);
  const step = [50, 100, 250, 500, 1000, 2000, 5000].find((s) => span / s <= 10) ?? 10000;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.font = 'bold 12px sans-serif';
  const label = (t: string, x: number, y: number) => {
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.lineWidth = 3;
    ctx.strokeText(t, x, y);
    ctx.fillStyle = '#b0002a';
    ctx.fillText(t, x, y);
  };
  ctx.setLineDash([4, 4]);
  for (let gx = Math.ceil(region.x / step) * step; gx <= region.x + region.width; gx += step) {
    const x = Math.round((gx - region.x) * scale) + 0.5;
    ctx.strokeStyle = 'rgba(176,0,42,.35)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ctx.canvas.height); ctx.stroke();
    label(String(gx), x + 3, 13);
  }
  for (let gy = Math.ceil(region.y / step) * step; gy <= region.y + region.height; gy += step) {
    const y = Math.round((gy - region.y) * scale) + 0.5;
    ctx.strokeStyle = 'rgba(176,0,42,.35)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ctx.canvas.width, y); ctx.stroke();
    if (gy > region.y) label(String(gy), 3, y - 3);
  }
  ctx.restore();
}

async function canvasToBase64(canvas: HTMLCanvasElement, quality: number): Promise<string> {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
  if (!blob) throw new Error("Impossible d'encoder l'image.");
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

export { ApiError };
