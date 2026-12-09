/** Données sérialisables de la carte : c'est ce qui sera sauvegardé en JSON. */
export interface OverlayState {
  /** Image du croquis (data URL pour l'instant ; chemin de fichier une fois sous Tauri). */
  src: string | null;
  name: string;
  opacity: number;
  visible: boolean;
}

/** Type de calque : détermine quels outils peuvent y dessiner. */
export type LayerKind = 'land' | 'stamps' | 'paths' | 'text' | 'tint';

export const LAYER_KINDS: Record<LayerKind, { label: string; icon: string }> = {
  land: { label: 'Terre & mer', icon: '◐' },
  stamps: { label: 'Éléments', icon: '▲' },
  paths: { label: 'Tracés', icon: '〰' },
  text: { label: 'Texte', icon: 'T' },
  tint: { label: 'Lumière & ombre', icon: '☀' },
};

/** Un élément posé sur la carte (montagne, arbre, ville…). */
export interface Stamp {
  id: string;
  /** Référence de l'asset, ex. « builtin/tampons/Montagnes Anima/montagne.png ». */
  asset: string;
  /** Centre, en pixels de carte. */
  x: number;
  y: number;
  /** Taille du plus grand côté, en pixels de carte (indépendant de la résolution de l'image). */
  size: number;
  /** Rotation en degrés. */
  rotation: number;
  flipX: boolean;
}

/** Faux pour les assets orientés (rose des vents…) : jamais retournés au hasard. */
export function canRandomFlip(asset: string | null | undefined): boolean {
  return !!asset && !/rose|boussole|compass/i.test(asset);
}

/** Apparence d'un texte (nom de région, de ville…). */
export interface LabelStyle {
  font: string;
  /** Taille du texte, en pixels de carte. */
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  uppercase: boolean;
  /** Espacement entre lettres, en fraction de la taille (0.1 = 10 %). */
  letterSpacing: number;
  /** Contour clair autour des lettres pour la lisibilité, en pixels de carte. */
  haloWidth: number;
  haloColor: string;
  /** Courbure : angle de l'arc en degrés (0 = droit, positif = bombé vers le haut). */
  curve: number;
  opacity: number;
}

export interface Label {
  id: string;
  text: string;
  x: number;
  y: number;
  rotation: number;
  style: LabelStyle;
  /**
   * Texte sur tracé : points de la ligne que suivent les lettres, relatifs à (x, y) et avant rotation.
   * Absent = texte droit ou en arc (style.curve).
   */
  path?: { x: number; y: number }[];
}

export function defaultLabelStyle(scale = 1): LabelStyle {
  return {
    font: 'IM Fell English',
    size: Math.round(120 * scale),
    color: '#2b1d0e',
    bold: false,
    italic: false,
    uppercase: false,
    letterSpacing: 0.08,
    haloWidth: Math.round(10 * scale),
    haloColor: '#eadcb8',
    curve: 0,
    opacity: 1,
  };
}

/** Hiérarchie des textes (tailles pour une carte de 8192 px, à multiplier par l'échelle de la carte). */
export const LABEL_PRESETS: Record<string, { label: string; style: Partial<LabelStyle> }> = {
  royaume: { label: 'Royaume', style: { font: 'Cinzel', size: 280, uppercase: true, letterSpacing: 0.3, bold: true, italic: false, haloWidth: 14, color: '#2b1d0e' } },
  region: { label: 'Région', style: { font: 'IM Fell English SC', size: 170, uppercase: true, letterSpacing: 0.22, bold: false, italic: false, haloWidth: 10, color: '#2b1d0e' } },
  ville: { label: 'Ville', style: { font: 'IM Fell English', size: 100, uppercase: false, letterSpacing: 0.08, bold: false, italic: false, haloWidth: 10, color: '#2b1d0e' } },
  village: { label: 'Village', style: { font: 'IM Fell English', size: 72, uppercase: false, letterSpacing: 0.08, bold: false, italic: false, haloWidth: 9, color: '#2b1d0e' } },
  mer: { label: 'Mer', style: { font: 'IM Fell English', size: 190, uppercase: false, letterSpacing: 0.25, bold: false, italic: true, haloWidth: 0, color: '#2c4a5a' } },
  montagne: { label: 'Montagnes', style: { font: 'IM Fell English SC', size: 115, uppercase: false, letterSpacing: 0.18, bold: false, italic: true, haloWidth: 10, color: '#4a3520' } },
  foret: { label: 'Forêt', style: { font: 'IM Fell English', size: 105, uppercase: false, letterSpacing: 0.12, bold: false, italic: true, haloWidth: 10, color: '#33461f' } },
  lieu: { label: 'Lieu', style: { font: 'IM Fell English', size: 78, uppercase: false, letterSpacing: 0.08, bold: false, italic: true, haloWidth: 9, color: '#2b1d0e' } },
};

/** Preset de texte adapté à la taille de la carte. */
export function labelPreset(id: string, scale: number): Partial<LabelStyle> | null {
  const p = LABEL_PRESETS[id];
  if (!p) return null;
  const st = { ...p.style };
  if (st.size !== undefined) st.size = Math.round(st.size * scale);
  if (st.haloWidth !== undefined) st.haloWidth = Math.round(st.haloWidth * scale);
  return st;
}

/** Apparence d'un tracé (rivière, route, frontière…). */
export interface PathStyle {
  color: string;
  /** Épaisseur en pixels de carte. */
  width: number;
  /** Motif de tirets en multiples de l'épaisseur : [trait, espace, trait, espace…] ; vide = continu. */
  dash: number[];
  /** S'affine vers le début du tracé (rivières : de la source vers l'embouchure). */
  taper: boolean;
  /** Courbe lissée passant par les points. */
  smooth: boolean;
  opacity: number;
  /** Faille : trait irrégulier, gouffre sombre bordé d'un rebord clair (absent = trait simple). */
  fissure?: boolean;
  /** Faille : petites ramifications sur les côtés. */
  branches?: boolean;
  /** Falaise : bande de terre translucide accolée au bord d'un plateau ; width = largeur de la bande. */
  cliff?: boolean;
  /** Falaise : place la bande de l'autre côté du tracé. */
  flip?: boolean;
  /** Brume : volutes douces le long du tracé (ouvert) ou dans la zone (fermé) ; width = largeur du banc / taille des volutes. */
  mist?: boolean;
  /** Nuages (avec mist) : cumulus éclairés au lieu de brume ; width = taille d'un amas. */
  cloud?: boolean;
  /** Rivière : creuse la terre le long du tracé et laisse voir la mer (et ses textures) dessous. */
  carve?: boolean;
}

export interface MapPath {
  id: string;
  points: { x: number; y: number }[];
  closed: boolean;
  style: PathStyle;
}

export const PATH_PRESETS: Record<string, { label: string; style: PathStyle }> = {
  river: { label: 'Rivière', style: { color: '#3f6f8c', width: 22, dash: [], taper: true, smooth: true, opacity: 0.9, fissure: false, branches: false, cliff: false, carve: true } },
  road: { label: 'Route', style: { color: '#6e4a2a', width: 7, dash: [3, 1.6], taper: false, smooth: true, opacity: 0.9, fissure: false, branches: false, cliff: false } },
  trail: { label: 'Sentier', style: { color: '#6e4a2a', width: 6, dash: [0.01, 2.2], taper: false, smooth: true, opacity: 0.85, fissure: false, branches: false, cliff: false } },
  border: { label: 'Frontière', style: { color: '#8b2e2e', width: 9, dash: [4, 1.4, 0.6, 1.4], taper: false, smooth: true, opacity: 0.75, fissure: false, branches: false, cliff: false } },
  fissure: { label: 'Faille', style: { color: '#1f1915', width: 28, dash: [], taper: false, smooth: true, opacity: 1, fissure: true, branches: true, cliff: false } },
  cliff: { label: 'Falaise', style: { color: '#5e3f24', width: 180, dash: [], taper: false, smooth: true, opacity: 1, fissure: false, branches: false, cliff: true } },
  mist: { label: 'Brume', style: { color: '#f3f1ec', width: 360, dash: [], taper: false, smooth: true, opacity: 0.35, fissure: false, branches: false, cliff: false, mist: true } },
  cloud: { label: 'Nuages', style: { color: '#fbfaf6', width: 420, dash: [], taper: false, smooth: true, opacity: 0.9, fissure: false, branches: false, cliff: false, mist: true, cloud: true } },
};

/** Apparence de la terre et de la mer (en pixels de carte). */
export interface LandStyle {
  seaColor: string;
  seaOpacity: number;
  coastColor: string;
  coastWidth: number;
  /** 0 = côtes lisses, 1 = très découpées. */
  roughness: number;
  waveCount: number;
  waveSpacing: number;
  /** Ombre le long de la côte, côté terre (0–1). */
  innerShade: number;
  /** Halo d'eau peu profonde le long de la côte (0–1). */
  shallow: number;
  /** Couleur du halo côtier (absent = blanc, comme avant). */
  shallowColor?: string;
  /** Largeur du halo côtier, en pixels de carte (absent = 1,3 × l'espacement des vagues). */
  shallowWidth?: number;
  /** Nuages et reflets clairs sur la mer, avec des creux plus sombres (0–1 ; absent = aucun). */
  seaClouds?: number;
  /** Grain fin par-dessus la terre et la mer, pour casser l'effet lisse (0–1). */
  grain: number;
  /** Habillage de la mer : quadrillage discret (0–1, opacité). */
  grid: number;
  /** Habillage de la mer : lignes de navigation rayonnantes (0–1, opacité). */
  rhumb: number;
}

export interface LandData {
  /** Contours (extérieurs et trous), chacun en coordonnées entières à plat : [x0, y0, x1, y1, …]. */
  rings: number[][];
  style: LandStyle;
}

/**
 * Ambiances de mer : couleur et opacité de l'eau, halo côtier, nuages. Le reste du style (côtes, vagues) est gardé.
 * La largeur du halo est en pixels pour une carte de 8192 px (mise à l'échelle de la carte à l'application).
 */
export const SEA_PRESETS: Record<string, { label: string; style: Partial<LandStyle> }> = {
  parchment: { label: 'Parchemin', style: { seaColor: '#6f93a3', seaOpacity: 0.55, shallow: 0.5, shallowColor: '#ffffff', shallowWidth: 58, seaClouds: 0 } },
  navy: { label: 'Marine', style: { seaColor: '#163f6b', seaOpacity: 0.92, shallow: 0.95, shallowColor: '#7fd6d2', shallowWidth: 260, seaClouds: 0.55 } },
  lagoon: { label: 'Lagon', style: { seaColor: '#1f7f98', seaOpacity: 0.88, shallow: 1, shallowColor: '#bff5e6', shallowWidth: 320, seaClouds: 0.35 } },
  northern: { label: 'Mer du Nord', style: { seaColor: '#3d5a6e', seaOpacity: 0.9, shallow: 0.7, shallowColor: '#c9dde6', shallowWidth: 180, seaClouds: 0.5 } },
  night: { label: 'Nuit', style: { seaColor: '#101c33', seaOpacity: 0.95, shallow: 0.8, shallowColor: '#5b86b8', shallowWidth: 220, seaClouds: 0.45 } },
};

/** Style complet après application d'une ambiance de mer ; scale = taille de la carte / 8192. */
export function applySeaPreset(style: LandStyle, id: string, scale: number): LandStyle {
  const p = SEA_PRESETS[id]?.style;
  if (!p) return style;
  return { ...style, ...p, shallowWidth: Math.round((p.shallowWidth ?? 58) * scale) };
}

export function defaultLandStyle(scale = 1): LandStyle {
  return {
    seaColor: '#6f93a3',
    seaOpacity: 0.55,
    coastColor: '#3b2a18',
    coastWidth: Math.round(7 * scale),
    roughness: 0.5,
    waveCount: 3,
    waveSpacing: Math.round(45 * scale),
    innerShade: 0.5,
    shallow: 0.5,
    shallowColor: '#ffffff',
    shallowWidth: Math.round(58 * scale),
    seaClouds: 0,
    grain: 0.5,
    grid: 0,
    rhumb: 0,
  };
}

export interface Layer {
  id: string;
  name: string;
  kind: LayerKind;
  visible: boolean;
  opacity: number;
  locked: boolean;
  /** Les éléments plus bas sur la carte passent devant (utile pour forêts et montagnes). */
  depthSort: boolean;
  /** Option : ombre de contact douce sous chaque tampon, pour l'ancrer au sol (désactivée par défaut). */
  contactShadow?: boolean;
  stamps: Stamp[];
  labels: Label[];
  paths: MapPath[];
  /** Uniquement pour les calques « Terre & mer ». */
  land?: LandData;
}

export interface MapDocument {
  version: 1;
  width: number;
  height: number;
  /** Du bas (index 0) vers le haut. */
  layers: Layer[];
  overlay: OverlayState;
}

export const MIN_MAP_SIZE = 512;
export const MAX_MAP_SIZE = 16384;

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function createLayer(kind: LayerKind, name = LAYER_KINDS[kind].label, scale = 1): Layer {
  const layer: Layer = { id: newId(), name, kind, visible: true, opacity: 1, locked: false, depthSort: kind === 'stamps', stamps: [], labels: [], paths: [] };
  if (kind === 'land') layer.land = { rings: [], style: defaultLandStyle(scale) };
  return layer;
}

export function createDocument(width = 8192, height = 8192): MapDocument {
  const scale = Math.max(width, height) / 8192;
  return {
    version: 1,
    width,
    height,
    layers: [
      createLayer('land', 'Terre & mer', scale),
      createLayer('stamps', 'Reliefs'),
      createLayer('stamps', 'Forêts'),
      createLayer('paths', 'Rivières & routes'),
      createLayer('stamps', 'Villes'),
      createLayer('text', 'Texte'),
    ],
    overlay: { src: null, name: '', opacity: 0.5, visible: true },
  };
}
