import { newId } from '../doc/document';
import { addItemsCommand, findItem, ITEM_KINDS, listOf, movedProps, pick, removeItemsCommand, updateItemsCommand, type Item, type ItemChange, type ItemKind } from '../doc/items';
import { batchCommand, type Command } from '../doc/store';
import type { Tool } from '../editor';
import { isTyping } from '../render/viewport';
import type { Point, ToolContext, ToolHandler } from './context';
import { EraserTool } from './eraserTool';
import { LandTool } from './landTool';
import { PaintTool } from './paintTool';
import { PathTool } from './pathTool';
import { SelectTool } from './selectTool';
import { StampTool } from './stampTool';
import { TextTool } from './textTool';
import { TintTool } from './tintTool';

const SIZE_MIN = 16;
const SIZE_MAX = 4096;
const TINT_MIN = 2;
const clampSize = (v: number, min = SIZE_MIN) => Math.round(Math.min(SIZE_MAX, Math.max(min, v)));
const norm = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

type Group = { layerId: string; items: { kind: ItemKind; item: Item }[] };

/** Distribue les événements souris / clavier à l'outil actif et gère les opérations sur la sélection. */
export class ToolManager {
  private handlers: Record<Tool, ToolHandler>;
  private current: ToolHandler;
  private pointerDown: number | null = null;

  constructor(private ctx: ToolContext, private canvas: HTMLElement) {
    this.handlers = {
      select: new SelectTool(ctx),
      stamp: new StampTool(ctx),
      eraser: new EraserTool(ctx),
      land: new LandTool(ctx),
      path: new PathTool(ctx),
      text: new TextTool(ctx),
      paint: new PaintTool(ctx),
      tint: new TintTool(ctx),
    };
    this.current = this.handlers[ctx.editor.tool];
    this.current.activate();
    ctx.editor.onChange(() => this.syncTool());

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || ctx.viewport.isSpaceHeld || ctx.viewport.isPanning) return;
      this.pointerDown = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      this.current.down(this.mapPoint(e), e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (ctx.viewport.isPanning) return;
      this.current.move(this.mapPoint(e), e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointerDown) return;
      this.pointerDown = null;
      this.current.up(this.mapPoint(e), e);
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointerleave', () => this.current.leave());
    canvas.addEventListener('dblclick', (e) => this.current.dblclick?.(this.mapPoint(e), e));

    ctx.viewport.wheelInterceptor = (e) => this.onWheel(e);
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  private syncTool(): void {
    const next = this.handlers[this.ctx.editor.tool];
    if (next === this.current) return;
    this.current.deactivate();
    this.current = next;
    next.activate();
  }

  private mapPoint(e: MouseEvent): Point {
    const r = this.canvas.getBoundingClientRect();
    return this.ctx.viewport.screenToMap(e.clientX - r.left, e.clientY - r.top);
  }

  /** Maj+molette : taille · Alt+molette : rotation. */
  private onWheel(e: WheelEvent): boolean {
    if (!e.shiftKey && !e.altKey) return false;
    const delta = Math.sign(e.deltaY || e.deltaX); // avec Maj, certains navigateurs passent par deltaX
    if (!delta) return true;
    if (e.shiftKey) this.resize(delta < 0 ? 1.1 : 1 / 1.1);
    else this.rotate(delta < 0 ? 15 : -15);
    return true;
  }

  private onKey(e: KeyboardEvent): void {
    if (isTyping(e) || this.ctx.labelEditor.isOpen) return;
    if (this.current.key?.(e)) { e.preventDefault(); return; }
    if (e.altKey) return;
    const { editor } = this.ctx;
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (ctrl) {
      if (key === 'd') { e.preventDefault(); this.duplicateSelection(); }
      if (key === 'a') { e.preventDefault(); this.selectAllInActiveLayer(); }
      return;
    }
    switch (key) {
      case 'v': editor.setTool('select'); break;
      case 'b': editor.setTool('stamp'); break;
      case 'e': editor.setTool('eraser'); break;
      case 't': editor.setTool('land'); break;
      case 'p': editor.setTool('path'); break;
      case 'a': editor.setTool('text'); break;
      case 'x': editor.setTool('paint'); break;
      case 'l': editor.setTool('tint'); break;
      case 'escape':
        if (editor.tool !== 'select') editor.setTool('select');
        else editor.setSelection([]);
        break;
      case 'delete': case 'backspace': e.preventDefault(); this.deleteSelection(); break;
      case '[': this.resize(1 / 1.1); break;
      case ']': this.resize(1.1); break;
      case 'r': this.rotate(e.shiftKey ? -15 : 15); break;
      case 'f': this.flip(); break;
    }
  }

  // ---------- Transformations : réglage de l'outil en cours, ou sélection ----------

  private resize(factor: number): void {
    const { editor } = this.ctx;
    switch (editor.tool) {
      case 'stamp': editor.setStamp({ size: clampSize(editor.stamp.size * factor) }); return;
      case 'eraser': editor.setEraser({ radius: clampSize(editor.eraser.radius * factor) }); return;
      case 'land': editor.setLand({ radius: clampSize(editor.land.radius * factor) }); return;
      case 'paint': editor.setPaint({ radius: clampSize(editor.paint.radius * factor) }); return;
      case 'tint': editor.setTint({ radius: clampSize(editor.tint.radius * factor, TINT_MIN) }); return;
    }
    this.transformSelection('Redimensionner', (kind, item) => {
      if (kind === 'stamps') return { size: clampSize((item as { size: number }).size * factor) };
      const style = (item as { style: { size?: number; width?: number } }).style;
      if (kind === 'labels') return { style: { ...style, size: clampSize(style.size! * factor) } };
      return { style: { ...style, width: Math.max(1, Math.round(style.width! * factor * 10) / 10) } };
    });
  }

  private rotate(deg: number): void {
    const { editor } = this.ctx;
    if (editor.tool === 'stamp') { editor.setStamp({ rotation: norm(editor.stamp.rotation + deg) }); return; }
    if (editor.tool !== 'select' && editor.tool !== 'text') return;
    this.transformSelection('Pivoter', (kind, item) => (kind === 'paths' ? null : { rotation: norm((item as { rotation: number }).rotation + deg) }));
  }

  private flip(): void {
    const { editor } = this.ctx;
    if (editor.tool === 'stamp') { editor.setStamp({ flipX: !editor.stamp.flipX }); return; }
    if (editor.tool !== 'select') return;
    this.transformSelection('Miroir', (kind, item) => (kind === 'stamps' ? { flipX: !(item as { flipX: boolean }).flipX } : null));
  }

  /** Sélection regroupée par calque, sans les calques verrouillés. */
  private selected(): Group[] {
    const { editor, store } = this.ctx;
    const groups: Group[] = [];
    let locked = false;
    for (const [layerId, ids] of editor.selectionByLayer()) {
      const layer = store.doc.layers.find((l) => l.id === layerId);
      if (!layer) continue;
      if (layer.locked) { locked = true; continue; }
      const items = ids.map((id) => findItem(layer, id)).filter((f) => f !== null).map((f) => ({ kind: f!.kind, item: f!.item }));
      groups.push({ layerId, items });
    }
    if (locked) editor.notify('Les éléments des calques verrouillés sont ignorés.');
    return groups;
  }

  private transformSelection(label: string, fn: (kind: ItemKind, item: Item) => Record<string, unknown> | null): void {
    const cmds: Command[] = [];
    let n = 0;
    for (const g of this.selected()) {
      const changes: ItemChange[] = [];
      for (const { kind, item } of g.items) {
        const after = fn(kind, item);
        if (!after) continue;
        changes.push({ id: item.id, before: pick(item, Object.keys(after)), after });
      }
      if (changes.length) { cmds.push(updateItemsCommand(label, g.layerId, changes)); n += changes.length; }
    }
    if (n) this.ctx.store.execute(batchCommand(n > 1 ? `${label} ${n} éléments` : label, cmds));
  }

  private deleteSelection(): void {
    const doc = this.ctx.store.doc;
    const groups = this.selected().filter((g) => g.items.length);
    const n = groups.reduce((s, g) => s + g.items.length, 0);
    if (!n) return;
    const cmds = groups.map((g) => removeItemsCommand(doc, g.layerId, g.items.map((i) => i.item.id)));
    this.ctx.store.execute(batchCommand(n > 1 ? `Supprimer ${n} éléments` : 'Supprimer un élément', cmds));
    this.ctx.editor.setSelection([]);
  }

  private duplicateSelection(): void {
    const cmds: Command[] = [];
    const copies: { layerId: string; id: string }[] = [];
    for (const g of this.selected()) {
      for (const kind of ITEM_KINDS) {
        const items = g.items.filter((i) => i.kind === kind).map(({ item }) => {
          const offset = kind === 'stamps' ? (item as { size: number }).size * 0.3 : 60;
          const copy = { ...structuredClone(item), ...movedProps(item, offset, offset), id: newId() } as Item;
          copies.push({ layerId: g.layerId, id: copy.id });
          return copy;
        });
        if (items.length) cmds.push(addItemsCommand(g.layerId, kind, items));
      }
    }
    if (!copies.length) return;
    this.ctx.store.execute(batchCommand(copies.length > 1 ? `Dupliquer ${copies.length} éléments` : 'Dupliquer', cmds));
    this.ctx.editor.setSelection(copies);
  }

  private selectAllInActiveLayer(): void {
    const { editor } = this.ctx;
    const layer = editor.activeLayer;
    if (!layer || !layer.visible || layer.locked) return;
    editor.setTool('select');
    const items = ITEM_KINDS.flatMap((k) => listOf(layer, k).map((i) => ({ layerId: layer.id, id: i.id })));
    editor.setSelection(items);
    editor.notify(`${items.length} éléments sélectionnés dans « ${layer.name} »`);
  }
}
