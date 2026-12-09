import { CanvasSource, Texture } from 'pixi.js';
import type { Command } from '../doc/store';
import { fbm } from '../geo/noise';
import { TEXTURES, textureDef } from './textures';

/** Résolution des masques : 1 pixel de masque = SCALE pixels de carte (les transitions sont floues). */
export const MASK_SCALE = 4;
const TILE = 128;

export interface Mask {
  layerId: string;
  textureId: string;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: Texture;
  dirty: boolean;
}

export interface DabOptions {
  radius: number; // pixels de carte
  hardness: number; // 0 = très doux, 1 = net
  strength: number; // 0..1
  erase: boolean;
}

/** Canaux d'un calque « Lumière & ombre » : ombre (produit), lumière (superposition claire), lueur (addition). */
export const TINT_CHANNELS = ['tint-shadow', 'tint-light', 'tint-glow'] as const;
export type TintChannel = typeof TINT_CHANNELS[number];

interface Brush { x0: number; y0: number; w: number; h: number; amount: Float32Array }

/** Force du pinceau en chaque pixel du masque : bord flou, irrégulier si noisy (même bruit que les côtes). */
function brush(canvas: HTMLCanvasElement, x: number, y: number, o: DabOptions, noisy: boolean): Brush | null {
  const cx = x / MASK_SCALE, cy = y / MASK_SCALE;
  // Sous ~3 px de carte le pinceau tomberait entre les pixels du masque (1/4 de résolution) : au moins un pixel.
  const r = Math.max(0.75, o.radius / MASK_SCALE);
  const reach = noisy ? r * 1.3 : r; // le bord irrégulier peut dépasser le rayon
  const x0 = Math.max(0, Math.floor(cx - reach)), y0 = Math.max(0, Math.floor(cy - reach));
  const x1 = Math.min(canvas.width, Math.ceil(cx + reach)), y1 = Math.min(canvas.height, Math.ceil(cy + reach));
  const w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return null;
  const amount = new Float32Array(w * h);
  const hard = Math.min(0.95, o.hardness);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const px = x0 + i + 0.5, py = y0 + j + 0.5;
      const d = Math.hypot(px - cx, py - cy) / r;
      if (d * r > reach) continue;
      // Le bruit ne sert qu'au bord : inutile de le calculer au cœur du pinceau.
      const t = !noisy || d < 0.7 ? d : d / (1 + 0.28 * fbm(px * MASK_SCALE * 1.7, py * MASK_SCALE * 1.7));
      if (t >= 1) continue;
      const k = t <= hard ? 1 : 1 - (t - hard) / (1 - hard);
      amount[j * w + i] = k * k * (3 - 2 * k) * o.strength;
    }
  }
  return { x0, y0, w, h, amount };
}

interface TileBackup { mask: Mask; tx: number; ty: number; before: ImageData }

/** Masques de peinture des textures, par calque « Terre & mer » et par texture. Hors du document (trop lourds). */
export class MaskStore {
  private masks = new Map<string, Mask>();
  private listeners = new Set<() => void>();
  private flushQueued = false;
  private stroke: Map<string, TileBackup> | null = null;

  private key = (layerId: string, textureId: string) => `${layerId}:${textureId}`;

  /** Prévenu quand un masque est créé ou supprimé (l'affichage doit s'adapter). */
  onStructure(fn: () => void): void { this.listeners.add(fn); }

  get(layerId: string, textureId: string): Mask | undefined {
    return this.masks.get(this.key(layerId, textureId));
  }

  /** Masques existants d'un calque, dans l'ordre d'empilement des textures. */
  forLayer(layerId: string): Mask[] {
    return TEXTURES.map((t) => this.get(layerId, t.id)).filter((m): m is Mask => !!m);
  }

  clear(): void {
    for (const m of this.masks.values()) m.texture.destroy(true);
    this.masks.clear();
    this.emit();
  }

  private ensure(layerId: string, textureId: string, mapW: number, mapH: number): Mask {
    const k = this.key(layerId, textureId);
    let m = this.masks.get(k);
    if (!m) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(mapW / MASK_SCALE);
      canvas.height = Math.ceil(mapH / MASK_SCALE);
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const texture = new Texture({ source: new CanvasSource({ resource: canvas }) });
      m = { layerId, textureId, canvas, ctx, texture, dirty: false };
      this.masks.set(k, m);
      this.emit();
    }
    return m;
  }

  /** Masques non vides, encodés en PNG (pour la sauvegarde). */
  async exportMasks(): Promise<{ layerId: string; textureId: string; blob: Blob }[]> {
    const out: { layerId: string; textureId: string; blob: Blob }[] = [];
    for (const m of this.masks.values()) {
      const blob = await new Promise<Blob | null>((r) => m.canvas.toBlob(r, 'image/png'));
      if (blob) out.push({ layerId: m.layerId, textureId: m.textureId, blob });
    }
    return out;
  }

  /** Recharge un masque sauvegardé. */
  async importMask(layerId: string, textureId: string, data: Blob, mapW: number, mapH: number): Promise<void> {
    const bitmap = await createImageBitmap(data);
    const m = this.ensure(layerId, textureId, mapW, mapH);
    m.ctx.clearRect(0, 0, m.canvas.width, m.canvas.height);
    m.ctx.drawImage(bitmap, 0, 0, m.canvas.width, m.canvas.height);
    bitmap.close();
    this.markDirty(m);
  }

  beginStroke(): void {
    this.stroke = new Map();
  }

  /**
   * Un coup de pinceau à (x, y) en pixels de carte.
   * Peindre une texture recouvre les autres textures du même domaine (terre ou mer) au même endroit.
   */
  dab(layerId: string, textureId: string, mapW: number, mapH: number, x: number, y: number, o: DabOptions): void {
    const def = textureDef(textureId);
    if (!def) return;
    const target = o.erase ? this.get(layerId, textureId) : this.ensure(layerId, textureId, mapW, mapH);
    if (!target) return;
    const others = o.erase ? [] : TEXTURES.filter((t) => t.domain === def.domain && t.id !== textureId)
      .map((t) => this.get(layerId, t.id)).filter((m): m is Mask => !!m);

    const b = brush(target.canvas, x, y, o, true);
    if (!b) return;
    const white = (f: (a: number, v: number) => number) => (d: Uint8ClampedArray, i: number, v: number) => {
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = Math.round(f(d[i + 3] / 255, v) * 255);
    };
    if (o.erase) {
      this.apply(target, b, white((a, v) => a * (1 - v)));
    } else {
      this.apply(target, b, white((a, v) => a + v * (1 - a)));
      for (const m of others) this.apply(m, b, white((a, v) => a * (1 - v)));
    }
  }

  /** Masques « Lumière & ombre » existants d'un calque (ombre, lumière, lueur). */
  tintMasks(layerId: string): Mask[] {
    return TINT_CHANNELS.map((c) => this.get(layerId, c)).filter((m): m is Mask => !!m);
  }

  /**
   * Pinceau de lumière et d'ombre : dépose une couleur (bord doux, sans bruit) dans le canal choisi.
   * Effacer agit sur tous les canaux du calque.
   */
  tintDab(layerId: string, channel: TintChannel, mapW: number, mapH: number, x: number, y: number, o: DabOptions & { color: number }): void {
    if (o.erase) {
      for (const m of this.tintMasks(layerId)) {
        const b = brush(m.canvas, x, y, o, false);
        if (b) this.apply(m, b, (d, i, v) => { d[i + 3] = Math.round(d[i + 3] * (1 - v)); });
      }
      return;
    }
    const m = this.ensure(layerId, channel, mapW, mapH);
    const b = brush(m.canvas, x, y, o, false);
    if (!b) return;
    const cr = (o.color >> 16) & 255, cg = (o.color >> 8) & 255, cb = o.color & 255;
    this.apply(m, b, (d, i, v) => {
      // Composition « par-dessus », en couleurs non prémultipliées.
      const a = d[i + 3] / 255;
      const out = v + a * (1 - v);
      const keep = (a * (1 - v)) / out;
      d[i] = Math.round(cr + (d[i] - cr) * keep);
      d[i + 1] = Math.round(cg + (d[i + 1] - cg) * keep);
      d[i + 2] = Math.round(cb + (d[i + 2] - cb) * keep);
      d[i + 3] = Math.round(out * 255);
    });
  }

  private apply(mask: Mask, b: Brush, fn: (d: Uint8ClampedArray, i: number, v: number) => void): void {
    const { x0, y0, w, h, amount } = b;
    this.backup(mask, x0, y0, x0 + w, y0 + h);
    const img = mask.ctx.getImageData(x0, y0, w, h);
    const d = img.data;
    for (let p = 0; p < w * h; p++) {
      const v = amount[p];
      if (v) fn(d, p * 4, v);
    }
    mask.ctx.putImageData(img, x0, y0);
    this.markDirty(mask);
  }

  /** Termine le trait : retourne une commande annulable (ou null si rien n'a changé). */
  endStroke(label: string): Command | null {
    const backups = this.stroke;
    this.stroke = null;
    if (!backups || !backups.size) return null;
    const tiles = [...backups.values()].map((b) => ({
      ...b,
      after: b.mask.ctx.getImageData(b.tx * TILE, b.ty * TILE, b.before.width, b.before.height),
    }));
    const put = (key: 'before' | 'after') => {
      for (const t of tiles) {
        t.mask.ctx.putImageData(t[key], t.tx * TILE, t.ty * TILE);
        this.markDirty(t.mask);
      }
    };
    // Déjà appliqué pendant le trait : la première exécution ne refait rien.
    let first = true;
    return {
      label,
      apply: () => { if (first) { first = false; return; } put('after'); },
      revert: () => put('before'),
    };
  }

  /** Sauvegarde, avant sa première modification dans le trait, chaque tuile touchée. */
  private backup(mask: Mask, x0: number, y0: number, x1: number, y1: number): void {
    if (!this.stroke) return;
    for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y1 - 1) / TILE); ty++) {
      for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x1 - 1) / TILE); tx++) {
        const k = `${mask.layerId}:${mask.textureId}:${tx}:${ty}`;
        if (this.stroke.has(k)) continue;
        const tw = Math.min(TILE, mask.canvas.width - tx * TILE), th = Math.min(TILE, mask.canvas.height - ty * TILE);
        this.stroke.set(k, { mask, tx, ty, before: mask.ctx.getImageData(tx * TILE, ty * TILE, tw, th) });
      }
    }
  }

  /** Envoie les masques modifiés à la carte graphique, au plus une fois par image. */
  private markDirty(mask: Mask): void {
    mask.dirty = true;
    if (this.flushQueued) return;
    this.flushQueued = true;
    requestAnimationFrame(() => {
      this.flushQueued = false;
      for (const m of this.masks.values()) {
        if (m.dirty) { m.dirty = false; m.texture.source.update(); }
      }
    });
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}

export const maskStore = new MaskStore();
