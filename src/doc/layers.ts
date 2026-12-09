import type { Layer, MapDocument } from './document';
import type { Command } from './store';

const indexOf = (doc: MapDocument, id: string) => doc.layers.findIndex((l) => l.id === id);

export function addLayerCommand(layer: Layer, index: number): Command {
  const snapshot = structuredClone(layer);
  return {
    label: `Ajouter « ${layer.name} »`,
    apply: (doc) => { doc.layers.splice(index, 0, structuredClone(snapshot)); },
    revert: (doc) => { doc.layers.splice(indexOf(doc, snapshot.id), 1); },
  };
}

export function removeLayerCommand(doc: MapDocument, id: string): Command {
  const index = indexOf(doc, id);
  const snapshot = structuredClone(doc.layers[index]);
  return {
    label: `Supprimer « ${snapshot.name} »`,
    apply: (d) => { d.layers.splice(indexOf(d, id), 1); },
    revert: (d) => { d.layers.splice(index, 0, structuredClone(snapshot)); },
  };
}

/** Déplace un calque ; `to` est son index final dans le tableau. */
export function moveLayerCommand(doc: MapDocument, id: string, to: number): Command {
  const from = indexOf(doc, id);
  const move = (d: MapDocument, a: number, b: number) => {
    const [layer] = d.layers.splice(a, 1);
    d.layers.splice(b, 0, layer);
  };
  return {
    label: `Déplacer « ${doc.layers[from].name} »`,
    apply: (d) => move(d, from, to),
    revert: (d) => move(d, to, from),
  };
}

type LayerProps = Partial<Omit<Layer, 'id' | 'kind'>>;

/** Modifie des propriétés d'un calque (nom, visibilité, opacité, verrou). */
export function updateLayerCommand(label: string, id: string, before: LayerProps, after: LayerProps): Command {
  return {
    label,
    apply: (doc) => { Object.assign(doc.layers[indexOf(doc, id)], after); },
    revert: (doc) => { Object.assign(doc.layers[indexOf(doc, id)], before); },
  };
}
