import { Container, Graphics, Rectangle, Sprite, Texture, TilingSprite } from 'pixi.js';
import { ClipType, FillRule, PolyTree64, booleanOpWithPolyTree, type Paths64, type PolyPath64 } from 'clipper2-ts';
import type { LandData } from '../doc/document';
import { buildCoast, carveLand, flat, SHALLOW_BANDS, type CoastGeometry, type LandShape } from '../geo/land';
import { createGrainCanvas, createSeaCloudCanvas } from './parchment';
import { MASK_SCALE, type Mask } from '../paint/maskStore';
import { textureDef, textureTile } from '../paint/textures';

let grainTexture: Texture | null = null;
const grain = () => (grainTexture ??= Texture.from(createGrainCanvas()));
let cloudTexture: Texture | null = null;
const seaCloud = () => (cloudTexture ??= Texture.from(createSeaCloudCanvas()));

/**
 * Affichage d'un calque « Terre & mer » :
 * mer teintée + grain → halo d'eau peu profonde → vagues → habillage (quadrillage, lignes de navigation)
 * → terre (parchemin découpé, creusée par les rivières) + grain + ombre côtière → trait de côte.
 */
export class LandView {
  readonly container = new Container();

  private sea = new Graphics();
  /** Textures peintes : mer (sous la terre) et terre (découpées par le masque de la terre). */
  private seaPaint = new Container();
  private landPaint = new Container();
  private paintViews = new Map<Mask, PaintView>();
  /** Zone de la carte en cours de rendu (pixels de carte) : les textures peintes n'y sont rendues que là. */
  private view: ViewRect | null = null;
  private mapSize = { width: 0, height: 0 };
  private seaGrain: TilingSprite;
  private seaClouds: TilingSprite;
  private landGrain: TilingSprite;
  private shallow = new Graphics();
  private waves = new Graphics();
  private dress = new Graphics();
  private landGroup = new Container();
  private landFill: TilingSprite;
  private shade = new Graphics();
  private mask = new Graphics();
  private coastLine = new Graphics();

  private geometry: CoastGeometry | null = null;
  private geometryKey = '';
  private ringsRef: number[][] | null = null;
  private shape: LandShape | null = null;
  private shapeKey = '';
  private shapeGeometry: CoastGeometry | null = null;
  private drawKey = '';

  constructor(parchment: Texture) {
    this.landFill = new TilingSprite({ texture: parchment, width: 1, height: 1 });
    this.seaGrain = new TilingSprite({ texture: grain(), width: 1, height: 1 });
    this.landGrain = new TilingSprite({ texture: grain(), width: 1, height: 1 });
    for (const s of [this.seaGrain, this.landGrain]) s.tileScale.set(1.5);
    this.seaClouds = new TilingSprite({ texture: seaCloud(), width: 1, height: 1 });
    this.landGroup.addChild(this.landFill, this.landPaint, this.landGrain, this.shade, this.mask);
    this.landGroup.mask = this.mask;
    this.container.addChild(this.sea, this.seaPaint, this.seaClouds, this.seaGrain, this.shallow, this.waves, this.dress, this.landGroup, this.coastLine);
  }

  /** `cuts` : lits des rivières qui creusent la terre ; `cutsKey` change quand ils changent. */
  update(land: LandData, width: number, height: number, cuts: number[][] = [], cutsKey = ''): void {
    const st = land.style;
    const shallowWidth = st.shallowWidth ?? st.waveSpacing * 1.3;
    const geomKey = `${st.roughness}|${st.waveCount}|${st.waveSpacing}|${st.coastWidth}|${shallowWidth}`;
    let changed = false;
    if (land.rings !== this.ringsRef || geomKey !== this.geometryKey) {
      this.ringsRef = land.rings;
      this.geometryKey = geomKey;
      this.geometry = land.rings.length ? buildCoast(land.rings, st.roughness, st.waveCount, st.waveSpacing, st.coastWidth, shallowWidth) : null;
      changed = true;
    }
    // Le creusement est recalculé à part : modifier une rivière ne refait pas toute la côte.
    if (this.geometry !== this.shapeGeometry || cutsKey !== this.shapeKey) {
      this.shapeGeometry = this.geometry;
      this.shapeKey = cutsKey;
      this.shape = this.geometry ? carveLand(this.geometry.coast, cuts) : null;
      changed = true;
    }
    const drawKey = `${JSON.stringify(st)}|${width}|${height}`;
    if (!changed && drawKey === this.drawKey) return;
    this.drawKey = drawKey;
    this.draw(land, width, height);
  }

  private draw(land: LandData, width: number, height: number): void {
    const st = land.style;
    const g = this.geometry;
    const shape = this.shape;

    this.sea.clear().rect(0, 0, width, height).fill({ color: st.seaColor, alpha: st.seaOpacity });
    this.landFill.width = width;
    this.landFill.height = height;
    for (const s of [this.seaGrain, this.landGrain]) {
      s.width = width;
      s.height = height;
      s.alpha = st.grain ?? 0;
      s.visible = s.alpha > 0;
    }
    // Nuages de la mer : un motif couvre environ la moitié de la carte (grandes masses, raccord peu visible).
    const clouds = this.seaClouds;
    clouds.width = width;
    clouds.height = height;
    clouds.tileScale.set(Math.max(width, height) / 2 / clouds.texture.width);
    clouds.alpha = Math.min(1, st.seaClouds ?? 0);
    clouds.visible = clouds.alpha > 0;

    for (const gfx of [this.shallow, this.waves, this.dress, this.shade, this.mask, this.coastLine]) gfx.clear();
    drawSeaDressing(this.dress, st, width, height);
    this.landGroup.visible = !!g && !!shape;
    if (!g || !shape) return;

    const strokeAll = (gfx: Graphics, paths: { x: number; y: number }[][], style: Parameters<Graphics['stroke']>[0]) => {
      if (!paths.length) return;
      for (const p of paths) gfx.poly(flat(p), true);
      gfx.stroke(style);
    };

    // Eau peu profonde : bandes pleines empilées (dégradé), recouvertes côté terre.
    // Chaque bande est très transparente : leur empilement atteint 0,6 × shallow au ras de la côte.
    if (st.shallow > 0 && g.shallow.length) {
      const alpha = 1 - Math.pow(1 - Math.min(0.95, 0.6 * st.shallow), 1 / SHALLOW_BANDS.length);
      for (const band of g.shallow) fillPaths(this.shallow, band, { color: st.shallowColor ?? '#ffffff', alpha });
    }

    // Vagues : de plus en plus fines et pâles en s'éloignant.
    g.waves.forEach((wave, i) => {
      const fade = 1 - i / Math.max(1, g.waves.length);
      strokeAll(this.waves, wave, { width: Math.max(1, st.coastWidth * 0.45), color: st.coastColor, alpha: 0.55 * fade, join: 'round' });
    });

    // Masque de la terre : chaque île avec ses lacs et ses rivières creusées découpés.
    drawTree(this.mask, shape.tree, { color: 0xffffff });

    // Ombre côtière à l'intérieur des terres (et le long des berges) : bandes pleines empilées.
    if (st.innerShade > 0) {
      // Trait large centré sur les contours (côtes et berges) : le masque de la terre n'en garde que la moitié intérieure.
      // (Un remplissage de bandes échouait autour des rivières creusées, qui forment des trous étroits dans la terre.)
      for (const k of [7, 3]) strokeAll(this.shade, shape.outline, { width: st.coastWidth * k * 2, color: st.coastColor, alpha: 0.13 * st.innerShade, join: 'round' });
    }

    strokeAll(this.coastLine, shape.outline, { width: st.coastWidth, color: st.coastColor, join: 'round' });
  }

  /** Met à jour les textures peintes (une par masque existant). */
  updatePaint(masks: Mask[], width: number, height: number): void {
    this.mapSize = { width, height };
    for (const [mask, v] of this.paintViews) {
      if (!masks.includes(mask)) {
        v.container.destroy({ children: true });
        v.maskTexture.destroy(false);
        this.paintViews.delete(mask);
      }
    }
    for (const mask of masks) {
      let v = this.paintViews.get(mask);
      const def = textureDef(mask.textureId)!;
      if (!v) {
        const tiling = new TilingSprite({ texture: textureTile(def.id).texture, width, height });
        tiling.alpha = def.alpha;
        // Texture propre au masque (même image) dont on recadre la zone utile.
        const maskTexture = new Texture({ source: mask.texture.source, frame: new Rectangle(0, 0, mask.texture.width, mask.texture.height) });
        const maskSprite = new Sprite(maskTexture);
        maskSprite.scale.set(MASK_SCALE);
        const container = new Container();
        container.addChild(tiling, maskSprite);
        tiling.setMask({ mask: maskSprite, channel: 'alpha' });
        v = { container, tiling, maskSprite, maskTexture, key: '' };
        this.paintViews.set(mask, v);
      }
      v.key = '';
      this.crop(v);
      // Ré-ajouter remet en fin de liste : l'ordre final suit l'ordre des textures.
      (def.domain === 'sea' ? this.seaPaint : this.landPaint).addChild(v.container);
    }
  }

  /**
   * Indique la zone de la carte en train d'être rendue (écran ou tuile d'export).
   * Le masque d'une texture peinte passe par une image intermédiaire de la taille de ce qu'il couvre, à l'échelle
   * du zoom : sur toute la carte, au zoom maximal, elle dépasserait ce que la carte graphique sait faire
   * (8192 px × 8 = 65 536 px) et les textures disparaîtraient. On ne rend donc que la partie visible.
   */
  setView(view: ViewRect | null): void {
    this.view = view;
    for (const v of this.paintViews.values()) this.crop(v);
  }

  private crop(v: PaintView): void {
    const { width, height } = this.mapSize;
    const src = v.maskTexture.source;
    // Zone en pixels du masque (alignée sur sa grille), bornée à la carte.
    let x0 = 0, y0 = 0, x1 = src.width, y1 = src.height;
    if (this.view) {
      const r = this.view;
      x0 = Math.max(0, Math.floor(r.x / MASK_SCALE) - 1);
      y0 = Math.max(0, Math.floor(r.y / MASK_SCALE) - 1);
      x1 = Math.min(src.width, Math.ceil((r.x + r.width) / MASK_SCALE) + 1);
      y1 = Math.min(src.height, Math.ceil((r.y + r.height) / MASK_SCALE) + 1);
    }
    const empty = x1 <= x0 || y1 <= y0;
    const key = empty ? 'empty' : `${x0},${y0},${x1},${y1},${width},${height}`;
    if (key === v.key) return;
    v.key = key;
    v.container.visible = !empty;
    if (empty) return;

    // Une nouvelle texture à chaque recadrage : Pixi garde en cache le cadrage d'une texture déjà utilisée comme masque.
    const old = v.maskTexture;
    v.maskTexture = new Texture({ source: src, frame: new Rectangle(x0, y0, x1 - x0, y1 - y0) });
    v.maskSprite.texture = v.maskTexture;
    old.destroy(false);
    v.maskSprite.position.set(x0 * MASK_SCALE, y0 * MASK_SCALE);

    const px = x0 * MASK_SCALE, py = y0 * MASK_SCALE;
    v.tiling.position.set(px, py);
    v.tiling.width = Math.max(1, Math.min(width, x1 * MASK_SCALE) - px);
    v.tiling.height = Math.max(1, Math.min(height, y1 * MASK_SCALE) - py);
    v.tiling.tilePosition.set(-px, -py); // le motif reste accroché à la carte
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

/**
 * Habillage des grands vides océaniques, sous la terre (il n'apparaît que sur la mer) :
 * quadrillage discret et lignes de navigation rayonnant d'une rose centrale et de seize roses secondaires.
 */
function drawSeaDressing(g: Graphics, st: LandData['style'], width: number, height: number): void {
  const thin = Math.max(1, Math.max(width, height) / 5000);
  if ((st.grid ?? 0) > 0) {
    const step = Math.max(width, height) / 16;
    for (let x = step; x < width - 1; x += step) g.moveTo(x, 0).lineTo(x, height);
    for (let y = step; y < height - 1; y += step) g.moveTo(0, y).lineTo(width, y);
    g.stroke({ width: thin, color: st.coastColor, alpha: 0.3 * st.grid });
  }
  if ((st.rhumb ?? 0) > 0) {
    const cx = width / 2, cy = height / 2, R = Math.min(width, height) * 0.36;
    const origins = [{ x: cx, y: cy }];
    for (let k = 0; k < 16; k++) origins.push({ x: cx + Math.cos((k / 16) * Math.PI * 2) * R, y: cy + Math.sin((k / 16) * Math.PI * 2) * R });
    const ray = (o: { x: number; y: number }, a: number) => {
      const dx = Math.cos(a), dy = Math.sin(a);
      const tx = dx > 1e-9 ? (width - o.x) / dx : dx < -1e-9 ? -o.x / dx : Infinity;
      const ty = dy > 1e-9 ? (height - o.y) / dy : dy < -1e-9 ? -o.y / dy : Infinity;
      const t = Math.min(tx, ty);
      g.moveTo(o.x, o.y).lineTo(o.x + dx * t, o.y + dy * t);
    };
    // Vents principaux (8 directions) un peu plus marqués, quarts de vent plus fins.
    for (const o of origins) for (let k = 0; k < 32; k += 4) ray(o, (k / 32) * Math.PI * 2);
    g.stroke({ width: thin * 1.6, color: st.coastColor, alpha: 0.45 * st.rhumb });
    for (const o of origins) for (let k = 0; k < 32; k++) if (k % 4) ray(o, (k / 32) * Math.PI * 2);
    g.stroke({ width: thin, color: st.coastColor, alpha: 0.28 * st.rhumb });
  }
}

interface ViewRect { x: number; y: number; width: number; height: number }
interface PaintView { container: Container; tiling: TilingSprite; maskSprite: Sprite; maskTexture: Texture; key: string }

type FillStyle = { color: number | string; alpha?: number };

/** Remplit une hiérarchie de polygones : chaque extérieur avec ses trous découpés, récursivement. */
function drawTree(g: Graphics, node: PolyPath64, style: FillStyle): void {
  for (let i = 0; i < node.count; i++) {
    const outer = node.child(i);
    if (!outer.poly) continue;
    g.poly(flat(outer.poly)).fill(style);
    for (let j = 0; j < outer.count; j++) {
      const hole = outer.child(j);
      if (hole.poly) g.poly(flat(hole.poly)).cut();
    }
    for (let j = 0; j < outer.count; j++) drawTree(g, outer.child(j), style);
  }
}

/** Remplit des contours quelconques (trous gérés), sans superposition. */
function fillPaths(g: Graphics, paths: Paths64, style: FillStyle): void {
  if (!paths.length) return;
  const tree = new PolyTree64();
  booleanOpWithPolyTree(ClipType.Union, paths, null, tree, FillRule.NonZero);
  drawTree(g, tree, style);
}
