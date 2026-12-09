import type { Layer, MapDocument } from './document';

/** Mots-clés reliant une catégorie d'assets au nom d'un calque. */
export const STAMP_LAYER_HINTS: [RegExp, RegExp][] = [
  [/relief|montagne|rocher|mountain|hill|colline|falaise|cliff/i, /relief|montagne/i],
  [/v[ée]g[ée]tation|arbre|for[êe]t|tree/i, /for[êe]t|arbre|v[ée]g[ée]tation/i],
  [/b[âa]timent|ville|village|cit[ée]|building|castle|ch[âa]teau|mystique|lieu/i, /ville|cit[ée]|b[âa]timent/i],
  [/ciel|nuage|vent|cloud|weather|m[ée]t[ée]o/i, /ciel|nuage|m[ée]t[ée]o|weather/i],
];

/** Calque d'éléments (non verrouillé) dont le nom correspond à la catégorie, s'il y en a un. */
export function stampLayerForCategory(doc: MapDocument, category: string): Layer | undefined {
  const layers = doc.layers.filter((l) => l.kind === 'stamps' && !l.locked);
  const hint = STAMP_LAYER_HINTS.find(([cat]) => cat.test(category))?.[1];
  return hint ? [...layers].reverse().find((l) => hint.test(l.name)) : undefined;
}
