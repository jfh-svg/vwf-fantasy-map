import type { Label, Layer, MapDocument, MapPath, Stamp } from './document';
import type { Command } from './store';

/** Tout ce qui se pose dans un calque et se sélectionne. */
export type ItemKind = 'stamps' | 'labels' | 'paths';
export type Item = Stamp | Label | MapPath;
export const ITEM_KINDS: ItemKind[] = ['stamps', 'labels', 'paths'];

const layerOf = (doc: MapDocument, layerId: string) => {
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!layer) throw new Error(`Calque introuvable : ${layerId}`);
  return layer;
};

/** Retrouve un élément (et sa catégorie) dans un calque. */
export function findItem(layer: Layer, id: string): { kind: ItemKind; item: Item; index: number } | null {
  for (const kind of ITEM_KINDS) {
    const list = listOf(layer, kind);
    const index = list.findIndex((i) => i.id === id);
    if (index >= 0) return { kind, item: list[index], index };
  }
  return null;
}

type Lists = Record<ItemKind, Item[]>;
export const listOf = (layer: Layer, kind: ItemKind): Item[] => (layer as unknown as Lists)[kind];
const setList = (layer: Layer, kind: ItemKind, list: Item[]) => { (layer as unknown as Lists)[kind] = list; };

const plural = (n: number, one: string) => (n > 1 ? `${one.replace('un élément', `${n} éléments`)}` : one);

export function addItemsCommand(layerId: string, kind: ItemKind, items: Item[], label = plural(items.length, 'Poser un élément')): Command {
  const snapshot = structuredClone(items);
  const ids = new Set(items.map((s) => s.id));
  return {
    label,
    apply: (doc) => { listOf(layerOf(doc, layerId), kind).push(...structuredClone(snapshot)); },
    revert: (doc) => {
      const layer = layerOf(doc, layerId);
      setList(layer, kind, listOf(layer, kind).filter((s) => !ids.has(s.id)));
    },
  };
}

/** Supprime des éléments de toutes catégories ; l'annulation les remet à leur rang. */
export function removeItemsCommand(doc: MapDocument, layerId: string, ids: string[], label?: string): Command {
  const layer = layerOf(doc, layerId);
  const idSet = new Set(ids);
  const removed = ITEM_KINDS.flatMap((kind) =>
    listOf(layer, kind).map((item, i) => ({ kind, item: structuredClone(item), i })).filter(({ item }) => idSet.has(item.id)),
  );
  return {
    label: label ?? plural(removed.length, 'Supprimer un élément'),
    apply: (d) => {
      const l = layerOf(d, layerId);
      for (const kind of ITEM_KINDS) setList(l, kind, listOf(l, kind).filter((s) => !idSet.has(s.id)));
    },
    revert: (d) => {
      const l = layerOf(d, layerId);
      for (const { kind, item, i } of removed) listOf(l, kind).splice(i, 0, structuredClone(item));
    },
  };
}

export interface ItemChange {
  id: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

/** Modifie des propriétés d'éléments (position, taille, style, texte…). Les valeurs sont copiées. */
export function updateItemsCommand(label: string, layerId: string, changes: ItemChange[]): Command {
  const frozen = changes.map((c) => ({ id: c.id, before: structuredClone(c.before), after: structuredClone(c.after) }));
  const write = (doc: MapDocument, key: 'before' | 'after') => {
    const layer = layerOf(doc, layerId);
    for (const c of frozen) {
      const found = findItem(layer, c.id);
      if (found) Object.assign(found.item, structuredClone(c[key]));
    }
  };
  return { label, apply: (d) => write(d, 'after'), revert: (d) => write(d, 'before') };
}

/** Copie des propriétés courantes d'un élément pour les clés données (pour construire un « avant »). */
export function pick(item: Item, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((k) => [k, structuredClone((item as unknown as Record<string, unknown>)[k])]));
}

/** Déplace un élément (quel que soit son type) depuis un état d'origine. */
export function movedProps(origin: Item, dx: number, dy: number): Record<string, unknown> {
  if ('points' in origin) return { points: origin.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
  return { x: origin.x + dx, y: origin.y + dy };
}

/**
 * Change l'ordre d'une liste d'éléments (ordre d'empilement : le dernier est dessus).
 * `depthSort` permet en même temps de passer le calque en ordre manuel ou automatique.
 */
export function reorderItemsCommand(
  label: string, doc: MapDocument, layerId: string, kind: ItemKind, order: string[], depthSort?: boolean,
): Command {
  const layer = layerOf(doc, layerId);
  const before = listOf(layer, kind).map((i) => i.id);
  const depthBefore = layer.depthSort;
  const sortBy = (d: MapDocument, ids: string[]) => {
    const l = layerOf(d, layerId);
    const rank = new Map(ids.map((id, i) => [id, i]));
    setList(l, kind, [...listOf(l, kind)].sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9)));
  };
  return {
    label,
    apply: (d) => { sortBy(d, order); if (depthSort !== undefined) layerOf(d, layerId).depthSort = depthSort; },
    revert: (d) => { sortBy(d, before); layerOf(d, layerId).depthSort = depthBefore; },
  };
}

/** Déplace des éléments vers un autre calque (posés au-dessus de ce qu'il contient). */
export function moveItemsToLayerCommand(doc: MapDocument, fromId: string, ids: string[], toId: string): Command {
  const from = layerOf(doc, fromId);
  const idSet = new Set(ids);
  const moves = ITEM_KINDS.map((kind) => ({ kind, items: listOf(from, kind).filter((i) => idSet.has(i.id)) })).filter((m) => m.items.length);
  const n = moves.reduce((s, m) => s + m.items.length, 0);
  const to = layerOf(doc, toId);
  const label = n > 1 ? `Déplacer ${n} éléments vers « ${to.name} »` : `Déplacer vers « ${to.name} »`;
  const remove = removeItemsCommand(doc, fromId, ids, label);
  const adds = moves.map((m) => addItemsCommand(toId, m.kind, m.items, label));
  return {
    label,
    apply: (d) => { remove.apply(d); for (const a of adds) a.apply(d); },
    revert: (d) => { for (const a of [...adds].reverse()) a.revert(d); remove.revert(d); },
  };
}
