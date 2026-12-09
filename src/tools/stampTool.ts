import { Sprite, Texture } from 'pixi.js';
import { canRandomFlip, newId, type Layer, type Stamp } from '../doc/document';
import { addItemsCommand } from '../doc/items';
import { halfExtents } from '../render/stampMath';
import type { Point, ToolContext, ToolHandler } from './context';

/** Pose des éléments : clic pour un seul, glisser pour « peindre » (forêts, chaînes…). */
export class StampTool implements ToolHandler {
  private ghost = new Sprite({ anchor: 0.5, alpha: 0.6 });
  private stroke: { layer: Layer; placed: Stamp[]; last: Point } | null = null;
  private cursor: Point | null = null;
  /** Variation prévue pour la prochaine pose (affichée dans l'aperçu). */
  private variation = { size: 1, flip: false };

  constructor(private ctx: ToolContext) {
    this.ghost.visible = false;
    ctx.renderer.tools.addChild(this.ghost);
    ctx.editor.onChange(() => this.updateGhost());
    ctx.library.onTextures(() => this.updateGhost());
  }

  activate(): void {
    this.ctx.viewport.cursorStyle = 'crosshair';
    this.reroll();
  }

  deactivate(): void {
    this.commit();
    this.cursor = null;
    this.updateGhost();
  }

  down(p: Point): void {
    const { editor } = this.ctx;
    if (!editor.stamp.asset) { editor.notify('Choisis d\'abord un élément dans la liste à gauche.'); return; }
    const layer = editor.activeLayer;
    if (!layer || layer.kind !== 'stamps') { editor.notify('Sélectionne un calque d\'éléments (▲) pour poser des tampons.'); return; }
    if (layer.locked) { editor.notify(`Le calque « ${layer.name} » est verrouillé.`); return; }
    if (!layer.visible) { editor.notify(`Le calque « ${layer.name} » est masqué.`); return; }
    this.stroke = { layer, placed: [], last: p };
    this.place(p);
  }

  move(p: Point): void {
    this.cursor = p;
    this.updateGhost();
    const s = this.stroke;
    if (!s) return;
    const spacing = this.ctx.editor.stamp.size * 0.6;
    if (Math.hypot(p.x - s.last.x, p.y - s.last.y) >= spacing) {
      s.last = p;
      this.place(p);
    }
  }

  up(): void {
    this.commit();
  }

  leave(): void {
    this.cursor = null;
    this.updateGhost();
  }

  private place(p: Point): void {
    const s = this.stroke!;
    const st = this.ctx.editor.stamp;
    const jitter = st.randomize && s.placed.length > 0 ? st.size * 0.15 : 0;
    const stamp: Stamp = {
      id: newId(),
      asset: st.asset!,
      x: p.x + (Math.random() - 0.5) * 2 * jitter,
      y: p.y + (Math.random() - 0.5) * 2 * jitter,
      size: Math.round(st.size * this.variation.size),
      rotation: st.rotation,
      flipX: st.flipX !== (this.variation.flip && canRandomFlip(st.asset)),
    };
    s.placed.push(stamp);
    // Aperçu immédiat ; l'historique ne reçoit qu'une entrée à la fin du trait.
    this.ctx.store.preview(() => s.layer.stamps.push(stamp));
    this.reroll();
  }

  private commit(): void {
    const s = this.stroke;
    this.stroke = null;
    if (!s || !s.placed.length) return;
    const ids = new Set(s.placed.map((x) => x.id));
    s.layer.stamps = s.layer.stamps.filter((x) => !ids.has(x.id));
    this.ctx.store.execute(addItemsCommand(s.layer.id, 'stamps', s.placed));
  }

  private reroll(): void {
    const st = this.ctx.editor.stamp;
    const r = st.randomize;
    this.variation = { size: r ? 0.85 + Math.random() * 0.3 : 1, flip: r && canRandomFlip(st.asset) && Math.random() < 0.5 };
    this.updateGhost();
  }

  private updateGhost(): void {
    const { editor, library } = this.ctx;
    const st = editor.stamp;
    const tex = st.asset ? library.texture(st.asset) : null;
    const show = editor.tool === 'stamp' && !!this.cursor && !!tex;
    this.ghost.visible = show;
    if (!show) return;
    this.ghost.texture = tex ?? Texture.EMPTY;
    const size = st.size * this.variation.size;
    const k = (halfExtents({ size }, tex).hw * 2) / tex!.width;
    this.ghost.scale.set(st.flipX !== (this.variation.flip && canRandomFlip(st.asset)) ? -k : k, k);
    this.ghost.angle = st.rotation;
    this.ghost.position.set(this.cursor!.x, this.cursor!.y);
  }
}
