import type { AssetLibrary } from '../assets/library';
import type { LayerKind, Layer } from '../doc/document';
import type { Store } from '../doc/store';
import type { EditorState } from '../editor';
import type { MapRenderer } from '../render/renderer';
import type { Viewport } from '../render/viewport';
import type { LabelEditor } from '../ui/labelEditor';

export interface ToolContext {
  store: Store;
  editor: EditorState;
  viewport: Viewport;
  renderer: MapRenderer;
  library: AssetLibrary;
  labelEditor: LabelEditor;
}

export interface Point { x: number; y: number }

export interface ToolHandler {
  down(p: Point, e: PointerEvent): void;
  move(p: Point, e: PointerEvent): void;
  up(p: Point, e: PointerEvent): void;
  leave(): void;
  activate(): void;
  deactivate(): void;
  dblclick?(p: Point, e: MouseEvent): void;
  /** Retourne true si la touche a été traitée par l'outil. */
  key?(e: KeyboardEvent): boolean;
}

/**
 * Calque cible pour un outil : le calque actif s'il est du bon type,
 * sinon le plus haut calque de ce type (qui devient actif).
 */
export function ensureLayerOfKind(ctx: ToolContext, kind: LayerKind, kindLabel: string): Layer | null {
  const { editor, store } = ctx;
  let layer = editor.activeLayer;
  if (layer?.kind !== kind) {
    layer = [...store.doc.layers].reverse().find((l) => l.kind === kind && !l.locked) ?? null;
    if (!layer) {
      editor.notify(`Ajoute un calque « ${kindLabel} » d'abord.`);
      return null;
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
