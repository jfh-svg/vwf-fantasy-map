import { Container, Graphics, ImageSource, Sprite, Texture, TilingSprite, type Renderer } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import type { MapDocument } from '../doc/document';
import { MASK_SCALE, maskStore, type Mask } from '../paint/maskStore';
import type { Store } from '../doc/store';
import { createParchmentCanvas, createVignetteCanvas } from './parchment';
import type { Layer } from '../doc/document';
import { drawLabel, labelFont } from './labelCanvas';
import { LandView } from './landView';
import { carvedBed, carvesLand, drawPath } from './pathDraw';
import { halfExtents, stampZ } from './stampMath';

/** Dessine le document. Ne contient aucune donnée propre : tout vient du Store. */
export class MapRenderer {
  readonly world = new Container();
  /** Les calques de la carte. */
  readonly content = new Container();
  /** Aides visuelles des outils (aperçu du tampon, sélection) : jamais exportées. */
  readonly tools = new Container();

  private shadow = new Graphics();
  private parchment: TilingSprite;
  private parchmentTexture: Texture;
  private landViews = new Map<string, LandView>();
  private vignette: Sprite;
  private overlay = new Sprite();
  private frame = new Graphics();

  private layerViews = new Map<string, Container>();
  private stampSprites = new Map<string, Sprite>();
  /** Ombres de contact : une par tampon, dans un conteneur sous les tampons de son calque. */
  private shadowSprites = new Map<string, Sprite>();
  private shadowLayers = new Map<string, Container>();
  private shadowTexture = Texture.from(createContactShadowCanvas());
  /** Calques « Lumière & ombre » : un sprite par canal peint, avec son mode de fusion. */
  private tintViews = new Map<string, Map<Mask, Sprite>>();
  /** Lits des rivières creusées, mis en cache par tracé. */
  private beds = new Map<string, { key: string; bed: number[][] }>();
  private labelViews = new Map<string, { sprite: Sprite; key: string }>();
  private pathViews = new Map<string, { gfx: Graphics; key: string }>();
  private pendingFonts = new Set<string>();
  private triedFonts = new Set<string>();
  private overlaySrc: string | null = null;
  private overlayToken = 0;
  /** Zone de la carte rendue à l'image en cours (pixels de carte). */
  private view: { x: number; y: number; width: number; height: number } | null = null;

  constructor(private store: Store, private library: AssetLibrary) {
    this.parchmentTexture = Texture.from(createParchmentCanvas());
    this.parchment = new TilingSprite({ texture: this.parchmentTexture, width: 1, height: 1 });
    this.vignette = new Sprite(Texture.from(createVignetteCanvas()));
    this.overlay.visible = false;
    this.world.addChild(this.shadow, this.parchment, this.content, this.vignette, this.overlay, this.frame, this.tools);

    store.subscribe((doc) => this.sync(doc));
    library.onTextures(() => this.sync(this.store.doc));
    maskStore.onStructure(() => this.sync(this.store.doc));
    this.sync(store.doc);
  }

  /**
   * Avant chaque rendu (écran ou tuile d'export), calcule la partie de la carte qui sera visible,
   * pour que les textures peintes ne soient rendues que là (voir LandView.setView).
   */
  trackView(pixi: Renderer): void {
    pixi.runners.prerender.add({
      prerender: (opts: { container?: Container; target?: unknown }) => {
        const root = opts.container;
        if (root !== this.world && root?.children.indexOf(this.world) === -1) return;
        const screen = !opts.target || opts.target === pixi.view.renderTarget;
        const t = opts.target as { width?: number; height?: number } | undefined;
        const w = screen ? pixi.screen.width : (t?.width ?? pixi.screen.width);
        const h = screen ? pixi.screen.height : (t?.height ?? pixi.screen.height);
        const s = this.world.scale.x || 1;
        // Rendu de la scène : la carte est placée par sa position ; export : le monde est rendu seul, même calcul.
        const view = { x: -this.world.x / s, y: -this.world.y / s, width: w / s, height: h / s };
        const v = this.view;
        if (v && v.x === view.x && v.y === view.y && v.width === view.width && v.height === view.height) return;
        this.view = view;
        for (const land of this.landViews.values()) land.setView(view);
      },
    });
  }

  /** Conteneur d'affichage d'un calque. */
  layerView(id: string): Container | undefined {
    return this.layerViews.get(id);
  }

  private sync(doc: MapDocument): void {
    const { width: w, height: h } = doc;
    this.parchment.width = w;
    this.parchment.height = h;
    this.vignette.width = w;
    this.vignette.height = h;
    this.shadow.clear().rect(w * 0.004, w * 0.004, w, h).fill({ color: 0x000000, alpha: 0.35 });
    this.frame.clear().rect(0, 0, w, h).stroke({ width: Math.max(4, w / 1500), color: 0x3b2a18 });

    this.syncLayers(doc);

    const o = doc.overlay;
    if (o.src !== this.overlaySrc) {
      this.overlaySrc = o.src;
      void this.loadOverlay(o.src, doc);
    }
    this.overlay.alpha = o.opacity;
    this.overlay.visible = o.visible && o.src !== null && this.overlay.texture !== Texture.EMPTY;
  }

  private syncLayers(doc: MapDocument): void {
    const alive = new Set(doc.layers.map((l) => l.id));
    for (const [id, view] of this.layerViews) {
      if (!alive.has(id)) {
        this.landViews.get(id)?.destroy();
        this.landViews.delete(id);
        // Les éléments (tampons, textes, tracés) sont détruits plus bas par leur propre nettoyage :
        // les détruire ici aussi provoquerait une double destruction.
        view.removeChildren();
        view.destroy();
        this.layerViews.delete(id);
      }
    }

    const seenStamps = new Set<string>();
    const seenLabels = new Set<string>();
    const seenPaths = new Set<string>();
    const { cuts, cutsKey } = this.riverCuts(doc.layers);
    doc.layers.forEach((layer, i) => {
      let view = this.layerViews.get(layer.id);
      if (!view) {
        view = new Container({ sortableChildren: true });
        this.layerViews.set(layer.id, view);
        this.content.addChild(view);
      }
      view.visible = layer.visible;
      view.alpha = layer.opacity;
      view.label = layer.name;
      if (this.content.getChildIndex(view) !== i) this.content.setChildIndex(view, i);

      if (layer.land) {
        let land = this.landViews.get(layer.id);
        if (!land) {
          land = new LandView(this.parchmentTexture);
          land.setView(this.view);
          land.container.zIndex = -Infinity; // sous les éléments éventuels du calque
          this.landViews.set(layer.id, land);
          view.addChild(land.container);
        }
        land.update(layer.land, doc.width, doc.height, cuts, cutsKey);
        land.updatePaint(maskStore.forLayer(layer.id), doc.width, doc.height);
      }

      if (layer.kind === 'tint') this.syncTint(layer.id, view);

      // Ombres de contact : toutes sous les tampons du calque, au-dessus des tracés.
      let shadows = this.shadowLayers.get(layer.id);
      if (layer.stamps.length && !shadows) {
        shadows = new Container();
        shadows.zIndex = -1e5;
        this.shadowLayers.set(layer.id, shadows);
      }
      if (shadows) {
        if (shadows.parent !== view) view.addChild(shadows);
        shadows.visible = layer.contactShadow === true;
      }

      layer.stamps.forEach((stamp, index) => {
        seenStamps.add(stamp.id);
        let sprite = this.stampSprites.get(stamp.id);
        if (!sprite || sprite.destroyed) {
          sprite = new Sprite({ anchor: 0.5 });
          this.stampSprites.set(stamp.id, sprite);
        }
        if (sprite.parent !== view) view.addChild(sprite);
        const tex = this.library.texture(stamp.asset);
        if (tex) sprite.texture = tex;
        sprite.visible = sprite.texture !== Texture.EMPTY;
        const k = halfExtents(stamp, tex).hw * 2 / (sprite.texture.width || 1);
        sprite.scale.set(stamp.flipX ? -k : k, k);
        sprite.position.set(stamp.x, stamp.y);
        sprite.angle = stamp.rotation;
        sprite.zIndex = stampZ(layer, stamp, index, tex);

        let sh = this.shadowSprites.get(stamp.id);
        if (!sh || sh.destroyed) {
          sh = new Sprite({ texture: this.shadowTexture, anchor: 0.5 });
          this.shadowSprites.set(stamp.id, sh);
        }
        if (sh.parent !== shadows) shadows!.addChild(sh);
        // Ellipse aplatie posée au pied de l'élément (bas de la boîte, rotation comprise).
        const { hw, hh } = halfExtents(stamp, tex);
        const r = (stamp.rotation * Math.PI) / 180;
        sh.visible = sprite.visible;
        // Centrée sur le bas de l'image : la moitié inférieure dépasse sous le pied de l'élément.
        sh.position.set(stamp.x - Math.sin(r) * hh * 0.93, stamp.y + Math.cos(r) * hh * 0.93);
        sh.width = hw * 1.6;
        sh.height = Math.max(Math.min(hw, hh) * 0.45, 4);
      });

      // Tracés : sous les éléments du calque.
      layer.paths.forEach((path, index) => {
        seenPaths.add(path.id);
        let v = this.pathViews.get(path.id);
        if (!v) {
          v = { gfx: new Graphics(), key: '' };
          this.pathViews.set(path.id, v);
        }
        if (v.gfx.parent !== view) view.addChild(v.gfx);
        v.gfx.zIndex = -1e6 + index;
        const key = JSON.stringify([path.points, path.closed, path.style]);
        if (key !== v.key) {
          v.key = key;
          drawPath(v.gfx.clear(), path);
        }
      });

      // Textes : au-dessus des éléments du calque.
      layer.labels.forEach((label, index) => {
        seenLabels.add(label.id);
        let v = this.labelViews.get(label.id);
        if (!v) {
          v = { sprite: new Sprite({ anchor: 0.5 }), key: '' };
          this.labelViews.set(label.id, v);
        }
        if (v.sprite.parent !== view) view.addChild(v.sprite);
        v.sprite.zIndex = 1e6 + index;
        v.sprite.position.set(label.x, label.y);
        v.sprite.angle = label.rotation;
        v.sprite.alpha = label.style.opacity;
        const key = JSON.stringify([label.text, label.style, label.path ?? null]);
        if (key !== v.key && this.fontReady(labelFont(label.style))) {
          v.key = key;
          const old = v.sprite.texture;
          v.sprite.texture = Texture.from(drawLabel(label));
          if (old !== Texture.EMPTY) old.destroy(true);
        }
      });
    });

    for (const [id, v] of this.pathViews) {
      if (!seenPaths.has(id)) { v.gfx.destroy(); this.pathViews.delete(id); }
    }
    for (const [id, v] of this.labelViews) {
      if (!seenLabels.has(id)) {
        if (v.sprite.texture !== Texture.EMPTY) v.sprite.texture.destroy(true);
        v.sprite.destroy();
        this.labelViews.delete(id);
      }
    }

    for (const [id, sprite] of this.stampSprites) {
      if (!seenStamps.has(id)) {
        if (!sprite.destroyed) sprite.destroy();
        this.stampSprites.delete(id);
      }
    }
    for (const [id, sh] of this.shadowSprites) {
      if (!seenStamps.has(id)) {
        if (!sh.destroyed) sh.destroy();
        this.shadowSprites.delete(id);
      }
    }
    for (const [id, sprites] of this.tintViews) {
      if (!alive.has(id)) {
        for (const sp of sprites.values()) sp.destroy();
        this.tintViews.delete(id);
      }
    }
    for (const [id, c] of this.shadowLayers) {
      if (!alive.has(id)) {
        c.destroy({ children: true });
        this.shadowLayers.delete(id);
      }
    }
  }

  private syncTint(layerId: string, view: Container): void {
    let sprites = this.tintViews.get(layerId);
    if (!sprites) this.tintViews.set(layerId, (sprites = new Map()));
    const masks = maskStore.tintMasks(layerId);
    for (const [mask, sp] of sprites) {
      if (!masks.includes(mask)) { sp.destroy(); sprites.delete(mask); }
    }
    masks.forEach((mask, i) => {
      let sp = sprites.get(mask);
      if (!sp) {
        sp = new Sprite(mask.texture);
        sp.scale.set(MASK_SCALE);
        sp.blendMode = mask.textureId === 'tint-shadow' ? 'multiply' : mask.textureId === 'tint-light' ? 'screen' : 'add';
        sprites.set(mask, sp);
      }
      if (sp.parent !== view) view.addChild(sp);
      sp.zIndex = -1e7 + i; // ombre, puis lumière, puis lueur
    });
  }

  /** Lits de toutes les rivières creusées des calques visibles, et une clé qui change quand ils changent. */
  private riverCuts(layers: Layer[]): { cuts: number[][]; cutsKey: string } {
    const cuts: number[][] = [];
    const keys: string[] = [];
    const seen = new Set<string>();
    for (const layer of layers) {
      if (!layer.visible) continue;
      for (const path of layer.paths) {
        if (!carvesLand(path)) continue;
        const key = JSON.stringify([path.points, path.style]);
        let c = this.beds.get(path.id);
        if (!c || c.key !== key) {
          c = { key, bed: carvedBed(path) };
          this.beds.set(path.id, c);
        }
        seen.add(path.id);
        keys.push(key);
        cuts.push(...c.bed);
      }
    }
    for (const id of this.beds.keys()) if (!seen.has(id)) this.beds.delete(id);
    return { cuts, cutsKey: keys.join('|') };
  }

  /** Masque ce qui ne doit pas apparaître dans l'image exportée ; retourne la fonction qui rétablit l'affichage. */
  prepareExport(includeOverlay: boolean): () => void {
    const items = [this.tools, this.shadow, ...(includeOverlay ? [] : [this.overlay])];
    const before = items.map((c) => c.visible);
    for (const c of items) c.visible = false;
    return () => items.forEach((c, i) => { c.visible = before[i]; });
  }

  /** À appeler quand une police est ajoutée : redessine les textes qui l'utilisent. */
  refreshFonts(): void {
    this.triedFonts.clear();
    for (const v of this.labelViews.values()) v.key = '';
    this.sync(this.store.doc);
  }

  /** Taille affichée d'un texte (pour la sélection), en pixels de carte. */
  labelSize(id: string): { width: number; height: number } | null {
    const t = this.labelViews.get(id)?.sprite.texture;
    return t && t !== Texture.EMPTY ? { width: t.width, height: t.height } : null;
  }

  /** Une police pas encore chargée est demandée au navigateur ; les textes sont redessinés ensuite. */
  private fontReady(font: string): boolean {
    if (this.triedFonts.has(font) || document.fonts.check(font)) return true;
    if (!this.pendingFonts.has(font)) {
      this.pendingFonts.add(font);
      document.fonts.load(font).catch(() => undefined).finally(() => {
        this.pendingFonts.delete(font);
        this.triedFonts.add(font); // une seule tentative : en cas d'échec, police de repli
        this.sync(this.store.doc);
      });
    }
    return false;
  }

  private async loadOverlay(src: string | null, doc: MapDocument): Promise<void> {
    const token = ++this.overlayToken;
    let texture = Texture.EMPTY;
    if (src) {
      const img = new Image();
      img.src = src;
      try {
        await img.decode();
      } catch {
        console.error('Impossible de lire le croquis');
        return;
      }
      if (token !== this.overlayToken) return; // un autre chargement a pris le relais
      texture = new Texture({ source: new ImageSource({ resource: img }) });
    }
    const old = this.overlay.texture;
    this.overlay.texture = texture;
    if (old !== Texture.EMPTY) old.destroy(true);

    if (texture !== Texture.EMPTY) {
      // Ajuste le croquis à la carte en gardant ses proportions, centré.
      const s = Math.min(doc.width / texture.width, doc.height / texture.height);
      this.overlay.scale.set(s);
      this.overlay.position.set((doc.width - texture.width * s) / 2, (doc.height - texture.height * s) / 2);
    }
    this.overlay.visible = doc.overlay.visible && texture !== Texture.EMPTY;
  }
}

/** Tache sombre ronde aux bords très doux, étirée en ellipse sous chaque tampon. */
function createContactShadowCanvas(size = 128): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(20,14,8,0.55)');
  g.addColorStop(0.5, 'rgba(20,14,8,0.32)');
  g.addColorStop(1, 'rgba(20,14,8,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}
