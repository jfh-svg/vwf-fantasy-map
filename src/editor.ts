import { defaultLabelStyle, PATH_PRESETS, type LabelStyle, type Layer, type PathStyle } from './doc/document';
import type { Store } from './doc/store';

type Listener = () => void;

export type Tool = 'select' | 'stamp' | 'eraser' | 'land' | 'path' | 'text' | 'paint' | 'tint';

export interface StampSettings {
  asset: string | null;
  /** Taille du plus grand côté, en pixels de carte. */
  size: number;
  rotation: number;
  flipX: boolean;
  /** Varie taille, position et miroir à chaque pose (forêts, chaînes de montagnes…). */
  randomize: boolean;
  /** Écart de taille aléatoire, ± fraction de la taille (0–0.6). */
  sizeVariation: number;
  /** Décalage aléatoire de position en glissant, en fraction de la taille (0–1). */
  scatter: number;
  /** Distance entre deux poses en glissant, en fraction de la taille (0.2–1.5). */
  spacing: number;
  /** En glissant : tampons plus petits aux deux bouts du trait (chaîne qui s'effile). */
  taper: boolean;
}

export interface EraserSettings {
  /** Rayon en pixels de carte. */
  radius: number;
  /** N'efface que dans le calque actif (sinon : tous les calques visibles et déverrouillés). */
  activeLayerOnly: boolean;
}

export interface LandSettings {
  /** Ajouter de la terre ou creuser la mer (Alt inverse temporairement). */
  mode: 'add' | 'remove';
  shape: 'brush' | 'lasso';
  /** Rayon du pinceau, en pixels de carte. */
  radius: number;
}

export interface PaintSettings {
  texture: string;
  radius: number;
  hardness: number;
  strength: number;
  /** Effacer la texture choisie au lieu de la peindre (Alt inverse temporairement). */
  erase: boolean;
}

export type TintMode = 'shadow' | 'light' | 'glow';

/** Pinceau « Lumière & ombre » : ombre (produit), lumière (claire), lueur (additive, couleur libre). */
export interface TintSettings {
  mode: TintMode;
  /** Couleur de chaque mode (0xRRGGBB). */
  colors: Record<TintMode, number>;
  radius: number;
  hardness: number;
  strength: number;
  erase: boolean;
}

export const TINT_DEFAULT_COLORS: Record<TintMode, number> = { shadow: 0x1f2a4a, light: 0xffe6b0, glow: 0xffa040 };

/** Un élément sélectionné ; la sélection peut couvrir plusieurs calques. */
export interface SelectionItem {
  layerId: string;
  id: string;
}

/** État de l'éditeur qui ne fait pas partie de la carte (calque actif, outil…). */
export class EditorState {
  tool: Tool = 'select';
  stamp: StampSettings = {
    asset: null, size: 256, rotation: 0, flipX: false, randomize: true,
    sizeVariation: 0.15, scatter: 0.15, spacing: 0.6, taper: false,
  };
  eraser: EraserSettings = { radius: 200, activeLayerOnly: false };
  land: LandSettings = { mode: 'add', shape: 'brush', radius: 300 };
  paint: PaintSettings = { texture: 'grass', radius: 400, hardness: 0.3, strength: 0.6, erase: false };
  tint: TintSettings = { mode: 'shadow', colors: { ...TINT_DEFAULT_COLORS }, radius: 600, hardness: 0, strength: 0.18, erase: false };
  /** Style appliqué aux prochains textes / tracés (et modifié par les panneaux). */
  labelStyle: LabelStyle = defaultLabelStyle();
  pathStyle: PathStyle = structuredClone(PATH_PRESETS.river.style);
  selection: SelectionItem[] = [];
  message = '';

  private _activeLayerId: string | null = null;
  private listeners = new Set<Listener>();
  private messageTimer = 0;

  constructor(private store: Store) {
    this.validate();
    // Après une annulation ou une nouvelle carte, calque actif et sélection peuvent avoir disparu.
    store.subscribe(() => this.validate());
  }

  get activeLayerId(): string | null {
    return this._activeLayerId;
  }

  get activeLayer(): Layer | null {
    return this.store.doc.layers.find((l) => l.id === this._activeLayerId) ?? null;
  }

  setActiveLayer(id: string | null): void {
    if (id === this._activeLayerId) return;
    this._activeLayerId = id;
    this.emit();
  }

  setTool(tool: Tool): void {
    if (tool === this.tool) return;
    this.tool = tool;
    // La sélection survit à l'outil Texte (pour régler le style du texte qu'on vient de poser).
    if (tool !== 'select' && tool !== 'text') this.selection = [];
    this.emit();
  }

  setStamp(patch: Partial<StampSettings>): void {
    Object.assign(this.stamp, patch);
    this.emit();
  }

  setLabelStyle(patch: Partial<LabelStyle>): void {
    this.labelStyle = { ...this.labelStyle, ...patch };
    this.emit();
  }

  setPathStyle(patch: Partial<PathStyle>): void {
    this.pathStyle = { ...this.pathStyle, ...patch };
    this.emit();
  }

  setPaint(patch: Partial<PaintSettings>): void {
    Object.assign(this.paint, patch);
    this.emit();
  }

  setTint(patch: Partial<TintSettings>): void {
    Object.assign(this.tint, patch);
    this.emit();
  }

  setLand(patch: Partial<LandSettings>): void {
    Object.assign(this.land, patch);
    this.emit();
  }

  setEraser(patch: Partial<EraserSettings>): void {
    Object.assign(this.eraser, patch);
    this.emit();
  }

  setSelection(items: SelectionItem[]): void {
    this.selection = items;
    this.emit();
  }

  isSelected(layerId: string, id: string): boolean {
    return this.selection.some((s) => s.layerId === layerId && s.id === id);
  }

  /** Sélection regroupée par calque : calque → identifiants. */
  selectionByLayer(): Map<string, string[]> {
    const map = new Map<string, string[]>();
    for (const { layerId, id } of this.selection) {
      if (!map.has(layerId)) map.set(layerId, []);
      map.get(layerId)!.push(id);
    }
    return map;
  }

  /** Affiche un message temporaire dans la barre d'état. */
  notify(message: string): void {
    this.message = message;
    clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => { this.message = ''; this.emit(); }, 3500);
    this.emit();
  }

  onChange(fn: Listener): void {
    this.listeners.add(fn);
  }

  private validate(): void {
    const { layers } = this.store.doc;
    if (!layers.some((l) => l.id === this._activeLayerId)) {
      this._activeLayerId = layers.at(-1)?.id ?? null;
      this.emit();
    }
    if (this.selection.length) {
      const exists = ({ layerId, id }: SelectionItem) =>
        (() => {
          const l = layers.find((x) => x.id === layerId);
          return !!l && (l.stamps.some((s) => s.id === id) || l.labels.some((s) => s.id === id) || l.paths.some((s) => s.id === id));
        })();
      const kept = this.selection.filter(exists);
      if (kept.length !== this.selection.length) this.setSelection(kept);
    }
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
