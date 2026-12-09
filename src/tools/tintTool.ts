import { Graphics } from 'pixi.js';
import { createLayer, type Layer } from '../doc/document';
import { addLayerCommand } from '../doc/layers';
import { maskStore, type TintChannel } from '../paint/maskStore';
import type { TintMode } from '../editor';
import type { Point, ToolContext, ToolHandler } from './context';

const CHANNEL: Record<TintMode, TintChannel> = { shadow: 'tint-shadow', light: 'tint-light', glow: 'tint-glow' };
export const TINT_LABELS: Record<TintMode, string> = { shadow: 'Ombre', light: 'Lumière', glow: 'Lueur' };

/**
 * Calque cible du pinceau de lumière : le calque actif s'il convient, sinon le plus haut calque « Lumière & ombre ».
 * S'il n'y en a aucun, en crée un juste au-dessus de la terre (sous les tampons : relief du terrain).
 */
export function ensureTintLayer(ctx: Pick<ToolContext, 'editor' | 'store'>, create: boolean): Layer | null {
  const { editor, store } = ctx;
  let layer = editor.activeLayer;
  if (layer?.kind !== 'tint') {
    layer = [...store.doc.layers].reverse().find((l) => l.kind === 'tint' && !l.locked) ?? null;
    if (!layer) {
      if (!create) return null;
      const layers = store.doc.layers;
      const land = layers.reduce((top, l, i) => (l.kind === 'land' ? i : top), -1);
      layer = createLayer('tint', 'Lumière & ombre');
      store.execute(addLayerCommand(layer, land + 1));
    }
    editor.setActiveLayer(layer.id);
    editor.notify(`Calque actif : « ${layer.name} »`);
  }
  if (layer.locked || !layer.visible) {
    editor.notify(`Le calque « ${layer.name} » est ${layer.locked ? 'verrouillé' : 'masqué'}.`);
    return null;
  }
  return layer;
}

/** Pinceau d'ombre, de lumière et de lueurs, sur un calque dédié (non destructif). Alt : effacer le temps d'un tracé. */
export class TintTool implements ToolHandler {
  private ring = new Graphics();
  private cursor: Point | null = null;
  private stroke: { layer: Layer; last: Point; erase: boolean } | null = null;

  constructor(private ctx: ToolContext) {
    ctx.renderer.tools.addChild(this.ring);
    ctx.editor.onChange(() => this.drawRing());
    ctx.viewport.onChange(() => this.drawRing());
  }

  activate(): void {
    this.ctx.viewport.cursorStyle = 'crosshair';
    ensureTintLayer(this.ctx, false);
  }

  deactivate(): void {
    this.end();
    this.cursor = null;
    this.drawRing();
  }

  leave(): void {
    this.cursor = null;
    this.drawRing();
  }

  down(p: Point, e: PointerEvent): void {
    const layer = ensureTintLayer(this.ctx, true);
    if (!layer) return;
    const erase = this.ctx.editor.tint.erase !== e.altKey;
    this.stroke = { layer, last: p, erase };
    maskStore.beginStroke();
    this.dab(p);
  }

  move(p: Point): void {
    this.cursor = p;
    this.drawRing();
    const s = this.stroke;
    if (!s) return;
    const step = Math.max(2, this.ctx.editor.tint.radius * 0.2);
    const dist = Math.hypot(p.x - s.last.x, p.y - s.last.y);
    const n = Math.floor(dist / step);
    for (let i = 1; i <= n; i++) {
      this.dab({ x: s.last.x + ((p.x - s.last.x) * i * step) / dist, y: s.last.y + ((p.y - s.last.y) * i * step) / dist });
    }
    if (n) s.last = { x: s.last.x + ((p.x - s.last.x) * n * step) / dist, y: s.last.y + ((p.y - s.last.y) * n * step) / dist };
  }

  up(): void {
    this.end();
  }

  private dab(p: Point): void {
    const s = this.stroke!;
    const t = this.ctx.editor.tint;
    const { width, height } = this.ctx.store.doc;
    // Les touches se recouvrent (pas de 20 % du rayon) : l'intensité est répartie pour qu'un trait
    // donne à peu près l'opacité réglée, au lieu de saturer.
    const strength = 1 - Math.pow(1 - t.strength, 0.2);
    maskStore.tintDab(s.layer.id, CHANNEL[t.mode], width, height, p.x, p.y, {
      radius: t.radius, hardness: t.hardness, strength, erase: s.erase, color: t.colors[t.mode],
    });
  }

  private end(): void {
    const s = this.stroke;
    this.stroke = null;
    if (!s) return;
    const name = TINT_LABELS[this.ctx.editor.tint.mode].toLowerCase();
    const cmd = maskStore.endStroke(s.erase ? 'Effacer lumière & ombre' : `Peindre : ${name}`);
    if (cmd) this.ctx.store.execute(cmd);
  }

  private drawRing(): void {
    const g = this.ring.clear();
    const { editor, viewport } = this.ctx;
    if (editor.tool !== 'tint' || !this.cursor) return;
    const w = 1.5 / viewport.scale;
    const { x, y } = this.cursor;
    const r = editor.tint.radius;
    g.circle(x, y, r).stroke({ width: w * 3, color: 0x000000, alpha: 0.5 });
    g.circle(x, y, r).stroke({ width: w, color: editor.tint.erase ? 0xffffff : editor.tint.colors[editor.tint.mode] });
    if (editor.tint.hardness > 0.05) g.circle(x, y, r * editor.tint.hardness).stroke({ width: w, color: 0xffffff, alpha: 0.5 });
  }
}
