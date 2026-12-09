import { moveLayerCommand } from '../doc/layers';
import type { Store } from '../doc/store';
import { TINT_DEFAULT_COLORS, type EditorState, type TintMode } from '../editor';
import { ensureTintLayer } from '../tools/tintTool';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const SIZE_MIN = 2, SIZE_MAX = 4096;
const toSlider = (v: number) => Math.round((Math.log(v / SIZE_MIN) / Math.log(SIZE_MAX / SIZE_MIN)) * 1000);
const fromSlider = (v: number) => Math.round(SIZE_MIN * Math.pow(SIZE_MAX / SIZE_MIN, v / 1000));
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

/** Teintes rapides pour les lueurs (lave, cristaux, magie…). */
const GLOW_COLORS: [string, number][] = [
  ['Lave', 0xff6a1a], ['Feu doré', 0xffa040], ['Cristal', 0x5fd8ff], ['Arcane', 0xa66bff],
  ['Spectral', 0x6dffb0], ['Sang', 0xd02040], ['Clair de lune', 0xc8d8ff],
];

export function setupTintPanel(store: Store, editor: EditorState): void {
  const section = $('tint-settings');
  const tool = $<HTMLButtonElement>('tool-tint');
  const modes: Record<TintMode, HTMLButtonElement> = {
    shadow: $('tint-mode-shadow'), light: $('tint-mode-light'), glow: $('tint-mode-glow'),
  };
  const color = $<HTMLInputElement>('tint-color');
  const reset = $<HTMLButtonElement>('tint-color-reset');
  const chips = $('tint-glow-colors');
  const btnPaint = $<HTMLButtonElement>('tint-paint');
  const btnErase = $<HTMLButtonElement>('tint-erase');
  const size = $<HTMLInputElement>('tint-size');
  const hardness = $<HTMLInputElement>('tint-hardness');
  const strength = $<HTMLInputElement>('tint-strength');
  const under = $<HTMLButtonElement>('tint-depth-under');
  const over = $<HTMLButtonElement>('tint-depth-over');

  const setColor = (c: number) => {
    const t = editor.tint;
    editor.setTint({ colors: { ...t.colors, [t.mode]: c }, erase: false });
  };

  tool.onclick = () => editor.setTool('tint');
  for (const [m, b] of Object.entries(modes)) b.onclick = () => editor.setTint({ mode: m as TintMode, erase: false });
  color.oninput = () => setColor(parseInt(color.value.slice(1), 16));
  reset.onclick = () => setColor(TINT_DEFAULT_COLORS[editor.tint.mode]);
  const chipButtons = GLOW_COLORS.map(([name, c]) => {
    const b = document.createElement('button');
    b.title = name;
    b.style.background = hex(c);
    b.onclick = () => setColor(c);
    chips.appendChild(b);
    return { b, c };
  });
  btnPaint.onclick = () => editor.setTint({ erase: false });
  btnErase.onclick = () => editor.setTint({ erase: true });
  size.oninput = () => editor.setTint({ radius: fromSlider(Number(size.value)) });
  hardness.oninput = () => editor.setTint({ hardness: Number(hardness.value) });
  strength.oninput = () => editor.setTint({ strength: Number(strength.value) });

  /** Place le calque de lumière juste au-dessus de la terre, ou au-dessus des tampons (mais sous les textes). */
  const placeLayer = (where: 'under' | 'over') => {
    const layer = ensureTintLayer({ store, editor }, true);
    if (!layer) return;
    const others = store.doc.layers.filter((l) => l !== layer);
    let to: number;
    if (where === 'under') {
      to = others.reduce((top, l, i) => (l.kind === 'land' ? i : top), -1) + 1;
    } else {
      to = others.length;
      while (to > 0 && others[to - 1].kind === 'text') to--;
    }
    if (store.doc.layers.indexOf(layer) === to) return;
    store.execute(moveLayerCommand(store.doc, layer.id, to));
    editor.notify(where === 'under' ? `« ${layer.name} » passe sous les tampons` : `« ${layer.name} » passe au-dessus des tampons`);
  };
  under.onclick = () => placeLayer('under');
  over.onclick = () => placeLayer('over');

  const render = () => {
    tool.classList.toggle('active', editor.tool === 'tint');
    section.hidden = editor.tool !== 'tint';
    if (section.hidden) return;
    const t = editor.tint;
    for (const [m, b] of Object.entries(modes)) b.classList.toggle('active', m === t.mode);
    const c = t.colors[t.mode];
    color.value = hex(c);
    chips.hidden = t.mode !== 'glow';
    for (const { b, c: cc } of chipButtons) b.classList.toggle('active', cc === c);
    btnPaint.classList.toggle('active', !t.erase);
    btnErase.classList.toggle('active', t.erase);
    size.value = String(toSlider(t.radius));
    hardness.value = String(t.hardness);
    strength.value = String(t.strength);
    section.querySelector<HTMLElement>('[data-for="radius"]')!.textContent = `${t.radius} px`;
    section.querySelector<HTMLElement>('[data-for="hardness"]')!.textContent = `${Math.round(t.hardness * 100)} %`;
    section.querySelector<HTMLElement>('[data-for="strength"]')!.textContent = `${Math.round(t.strength * 100)} %`;
  };
  editor.onChange(render);
  store.subscribe(render);
  render();
}
