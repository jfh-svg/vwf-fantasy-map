import { applySeaPreset, SEA_PRESETS, type LandStyle, type Layer } from '../doc/document';
import { setLandCommand, setLandStyleCommand } from '../doc/land';
import type { Store } from '../doc/store';
import type { EditorState } from '../editor';
import { applyShape } from '../geo/land';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const SIZE_MIN = 16, SIZE_MAX = 4096;
const toSlider = (v: number) => Math.round((Math.log(v / SIZE_MIN) / Math.log(SIZE_MAX / SIZE_MIN)) * 1000);
const fromSlider = (v: number) => Math.round(SIZE_MIN * Math.pow(SIZE_MAX / SIZE_MIN, v / 1000));

/** Valeurs affichées pour les réglages absents d'un style (cartes plus anciennes). */
const FALLBACK: Partial<LandStyle> = { shallowColor: '#ffffff', shallowWidth: 58, seaClouds: 0 };

/** Réglages de l'outil Terre et style des côtes du calque actif. */
export function setupLandPanel(store: Store, editor: EditorState): void {
  const section = $('land-settings');
  const btnAdd = $<HTMLButtonElement>('land-add');
  const btnRemove = $<HTMLButtonElement>('land-remove');
  const btnBrush = $<HTMLButtonElement>('land-brush');
  const btnLasso = $<HTMLButtonElement>('land-lasso');
  const sizeRow = $('land-size-row');
  const size = $<HTMLInputElement>('land-size');
  const sizeValue = $('land-size-value');

  const landLayer = (): (Layer & { land: NonNullable<Layer['land']> }) | null => {
    const l = editor.activeLayer;
    return l?.land ? (l as Layer & { land: NonNullable<Layer['land']> }) : null;
  };

  btnAdd.onclick = () => editor.setLand({ mode: 'add' });
  btnRemove.onclick = () => editor.setLand({ mode: 'remove' });
  btnBrush.onclick = () => editor.setLand({ shape: 'brush' });
  btnLasso.onclick = () => editor.setLand({ shape: 'lasso' });
  size.oninput = () => editor.setLand({ radius: fromSlider(Number(size.value)) });

  $('land-fill').onclick = () => {
    const layer = landLayer();
    if (!layer || layer.locked) return;
    const { width: w, height: h } = store.doc;
    const after = applyShape([], [[{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }]], 'add');
    store.execute(setLandCommand('Tout en terre', layer.id, layer.land.rings, after));
  };
  $('land-clear').onclick = () => {
    const layer = landLayer();
    if (!layer || layer.locked || !layer.land.rings.length) return;
    store.execute(setLandCommand('Tout en mer', layer.id, layer.land.rings, []));
  };

  // --- Style : aperçu pendant le réglage, une seule entrée d'historique au relâchement ---
  const bindings: { input: HTMLInputElement; key: keyof LandStyle; format: (v: number) => string }[] = [];
  const bind = (id: string, key: keyof LandStyle, label: string, format: (v: number) => string = (v) => String(v)) => {
    const input = $<HTMLInputElement>(id);
    const isColor = input.type === 'color';
    let start: LandStyle | null = null;
    const value = () => (isColor ? input.value : Number(input.value));
    input.oninput = () => {
      const layer = landLayer();
      if (!layer) return;
      start ??= { ...layer.land.style };
      store.preview(() => { layer.land.style = { ...layer.land.style, [key]: value() }; });
    };
    input.onchange = () => {
      const layer = landLayer();
      if (!layer || !start) return;
      store.execute(setLandStyleCommand(label, layer.id, start, { ...layer.land.style, [key]: value() }));
      start = null;
    };
    bindings.push({ input, key, format });
  };
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  const px = (v: number) => `${v} px`;
  bind('land-sea-color', 'seaColor', 'Couleur de la mer');
  bind('land-coast-color', 'coastColor', 'Couleur du trait de côte');
  bind('land-sea-opacity', 'seaOpacity', 'Opacité de la mer', pct);
  bind('land-roughness', 'roughness', 'Côtes découpées', pct);
  bind('land-coast-width', 'coastWidth', 'Épaisseur du trait', px);
  bind('land-waves', 'waveCount', 'Lignes de vagues');
  bind('land-wave-spacing', 'waveSpacing', 'Espacement des vagues', px);
  bind('land-shade', 'innerShade', 'Ombre côtière', pct);
  bind('land-shallow', 'shallow', 'Eau peu profonde', pct);
  bind('land-shallow-color', 'shallowColor', 'Couleur du halo');
  bind('land-shallow-width', 'shallowWidth', 'Largeur du halo', px);
  bind('land-sea-clouds', 'seaClouds', 'Nuages sur la mer', pct);
  bind('land-grain', 'grain', 'Grain', pct);
  bind('land-grid', 'grid', 'Quadrillage de la mer', pct);
  bind('land-rhumb', 'rhumb', 'Lignes de navigation', pct);

  // Ambiances de mer : un clic applique couleur, opacité, halo et nuages (une entrée d'historique).
  const presetBox = $('land-sea-presets');
  presetBox.classList.add('sea-presets');
  for (const [id, p] of Object.entries(SEA_PRESETS)) {
    const b = document.createElement('button');
    b.textContent = p.label;
    b.style.background = p.style.seaColor ?? '';
    b.onclick = () => {
      const layer = landLayer();
      if (!layer || layer.locked) return;
      const scale = Math.max(store.doc.width, store.doc.height) / 8192;
      store.execute(setLandStyleCommand(`Mer : ${p.label}`, layer.id, layer.land.style, applySeaPreset(layer.land.style, id, scale)));
    };
    presetBox.appendChild(b);
  }

  const render = () => {
    section.hidden = editor.tool !== 'land';
    if (section.hidden) return;
    const st = editor.land;
    btnAdd.classList.toggle('active', st.mode === 'add');
    btnRemove.classList.toggle('active', st.mode === 'remove');
    btnBrush.classList.toggle('active', st.shape === 'brush');
    btnLasso.classList.toggle('active', st.shape === 'lasso');
    sizeRow.hidden = st.shape !== 'brush';
    size.value = String(toSlider(st.radius));
    sizeValue.textContent = `${st.radius} px`;

    const layer = landLayer();
    for (const { input, key, format } of bindings) {
      input.disabled = !layer;
      if (!layer) continue;
      const v = layer.land.style[key] ?? FALLBACK[key];
      if (input !== document.activeElement || input.type === 'color') input.value = String(v);
      const label = section.querySelector<HTMLElement>(`[data-for="${key}"]`);
      if (label && typeof v === 'number') label.textContent = format(v);
    }
  };
  editor.onChange(render);
  store.subscribe(render);
  render();
}
