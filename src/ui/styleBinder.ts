import type { Label, MapPath } from '../doc/document';
import { updateItemsCommand, type ItemChange } from '../doc/items';
import { batchCommand, type Store } from '../doc/store';
import type { EditorState } from '../editor';

type Styled = Label | MapPath;

/**
 * Relie des champs de réglage au style :
 * - des éléments sélectionnés du type donné (aperçu en direct, une entrée d'historique au relâchement) ;
 * - du style par défaut des prochains éléments.
 */
export function createStyleBinder<S extends object>(opts: {
  store: Store;
  editor: EditorState;
  kind: 'labels' | 'paths';
  setDefault: (patch: Partial<S>) => void;
}) {
  const { store, editor, kind } = opts;

  /** Éléments sélectionnés de ce type, hors calques verrouillés. */
  const targets = (): { layerId: string; item: Styled }[] => {
    const out: { layerId: string; item: Styled }[] = [];
    for (const [layerId, ids] of editor.selectionByLayer()) {
      const layer = store.doc.layers.find((l) => l.id === layerId);
      if (!layer || layer.locked) continue;
      for (const item of layer[kind] as Styled[]) if (ids.includes(item.id)) out.push({ layerId, item });
    }
    return out;
  };

  /** Applique un changement de style en une commande (ou en aperçu si `preview`). */
  let start: Map<string, object> | null = null;
  const preview = (patch: Partial<S>) => {
    opts.setDefault(patch);
    const t = targets();
    if (!t.length) return;
    start ??= new Map(t.map((x) => [x.item.id, structuredClone(x.item.style)]));
    store.preview(() => { for (const x of t) x.item.style = { ...x.item.style, ...patch } as never; });
  };
  const commit = (label: string) => {
    const t = targets();
    const before = start;
    start = null;
    if (!before || !t.length) return;
    const byLayer = new Map<string, ItemChange[]>();
    for (const x of t) {
      const b = before.get(x.item.id);
      if (!b) continue;
      const after = structuredClone(x.item.style);
      x.item.style = structuredClone(b) as never; // la commande ré-applique l'état final
      if (!byLayer.has(x.layerId)) byLayer.set(x.layerId, []);
      byLayer.get(x.layerId)!.push({ id: x.item.id, before: { style: b }, after: { style: after } });
    }
    store.execute(batchCommand(label, [...byLayer].map(([id, ch]) => updateItemsCommand(label, id, ch))));
  };
  const apply = (patch: Partial<S>, label: string) => { preview(patch); commit(label); };

  /** Champ continu (curseur, couleur) : aperçu pendant le réglage. Case / liste : application immédiate. */
  const bind = (input: HTMLInputElement | HTMLSelectElement, key: keyof S, read: () => unknown, label: string) => {
    const continuous = input instanceof HTMLInputElement && (input.type === 'range' || input.type === 'color');
    const patch = () => ({ [key]: read() }) as Partial<S>;
    if (continuous) {
      input.oninput = () => preview(patch());
      input.onchange = () => commit(label);
    } else {
      input.onchange = () => apply(patch(), label);
    }
  };

  return { targets, bind, apply, preview, commit };
}
