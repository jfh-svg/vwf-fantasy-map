import { PATH_PRESETS, type PathStyle } from '../doc/document';
import type { Store } from '../doc/store';
import type { EditorState } from '../editor';
import { createStyleBinder } from './styleBinder';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function setupPathPanel(store: Store, editor: EditorState): void {
  const section = $('path-settings');
  const presets = $('path-presets');
  const color = $<HTMLInputElement>('path-color');
  const width = $<HTMLInputElement>('path-width');
  const opacity = $<HTMLInputElement>('path-opacity');
  const dash = $<HTMLSelectElement>('path-dash');
  const smooth = $<HTMLInputElement>('path-smooth');
  const taper = $<HTMLInputElement>('path-taper');
  const fissure = $<HTMLInputElement>('path-fissure');
  const branches = $<HTMLInputElement>('path-branches');
  const cliff = $<HTMLInputElement>('path-cliff');
  const flip = $<HTMLInputElement>('path-flip');
  const mist = $<HTMLInputElement>('path-mist');
  const carve = $<HTMLInputElement>('path-carve');

  const binder = createStyleBinder<PathStyle>({ store, editor, kind: 'paths', setDefault: (p) => editor.setPathStyle(p) });
  binder.bind(color, 'color', () => color.value, 'Couleur du tracé');
  binder.bind(width, 'width', () => Number(width.value), 'Épaisseur du tracé');
  binder.bind(opacity, 'opacity', () => Number(opacity.value), 'Opacité du tracé');
  binder.bind(dash, 'dash', () => (dash.value ? dash.value.split(',').map(Number) : []), 'Motif du tracé');
  binder.bind(smooth, 'smooth', () => smooth.checked, 'Lissage');
  binder.bind(taper, 'taper', () => taper.checked, 'Affinement');
  binder.bind(fissure, 'fissure', () => fissure.checked, 'Faille');
  binder.bind(branches, 'branches', () => branches.checked, 'Ramifications');
  binder.bind(cliff, 'cliff', () => cliff.checked, 'Falaise');
  // Cocher un mode spécial applique son style complet (largeur, couleur…) : un tracé de 7 px ne ferait pas une brume.
  const modeToggle = (input: HTMLInputElement, preset: string) => {
    const plain = input.onchange;
    input.onchange = (e) => {
      const p = PATH_PRESETS[preset];
      if (input.checked) binder.apply(complete(p.style), `Style « ${p.label} »`);
      else plain?.call(input, e);
    };
  };
  binder.bind(flip, 'flip', () => flip.checked, 'Côté de la falaise');
  binder.bind(mist, 'mist', () => mist.checked, 'Brume');
  binder.bind(carve, 'carve', () => carve.checked, 'Rivière creusée');
  modeToggle(fissure, 'fissure');
  modeToggle(cliff, 'cliff');
  modeToggle(mist, 'mist');

  for (const [, preset] of Object.entries(PATH_PRESETS)) {
    const b = document.createElement('button');
    b.textContent = preset.label;
    b.onclick = () => binder.apply(complete(preset.style), `Style « ${preset.label} »`);
    presets.appendChild(b);
  }

  const render = () => {
    const t = binder.targets();
    section.hidden = !(editor.tool === 'path' || (editor.tool === 'select' && t.length > 0));
    if (section.hidden) return;
    const st = (t[0]?.item.style as PathStyle | undefined) ?? editor.pathStyle;
    color.value = st.color;
    width.value = String(st.width);
    opacity.value = String(st.opacity);
    const d = st.dash.join(',');
    dash.value = [...dash.options].some((o) => o.value === d) ? d : '';
    smooth.checked = st.smooth;
    taper.checked = st.taper;
    fissure.checked = !!st.fissure;
    branches.checked = !!st.branches;
    branches.disabled = !st.fissure;
    cliff.checked = !!st.cliff;
    flip.checked = !!st.flip;
    flip.disabled = !st.cliff || !!st.mist;
    mist.checked = !!st.mist;
    carve.checked = !!st.carve && !carveOff(st);
    taper.disabled = dash.disabled = !!st.fissure || !!st.cliff || !!st.mist;
    fissure.disabled = cliff.disabled = branches.disabled = !!st.mist;
    if (!st.mist) { fissure.disabled = !!st.cliff; cliff.disabled = false; branches.disabled = !st.fissure; }
    carve.disabled = carveOff(st);
    section.querySelector<HTMLElement>('[data-for="width"]')!.textContent = st.cliff || st.mist ? `${st.width} px (largeur)` : `${st.width} px`;
    section.querySelector<HTMLElement>('[data-for="opacity"]')!.textContent = `${Math.round(st.opacity * 100)} %`;
    for (const [i, [, p]] of Object.entries(PATH_PRESETS).entries()) {
      presets.children[i].classList.toggle('active', sameStyle(p.style, st));
    }
  };
  editor.onChange(render);
  store.subscribe(render);
  render();
}

/** Options facultatives d'un style : absentes = désactivées. */
const FLAGS: Partial<PathStyle> = { fissure: false, branches: false, cliff: false, flip: false, mist: false, cloud: false, carve: false };

/** Style complet d'un préréglage : les options qu'il ne cite pas sont remises à zéro (sinon une route resterait « brume »). */
function complete(style: PathStyle): PathStyle {
  return structuredClone({ ...FLAGS, ...style });
}

function sameStyle(a: PathStyle, b: PathStyle): boolean {
  const x = complete(a), y = complete(b);
  return (Object.keys({ ...x, ...y }) as (keyof PathStyle)[]).every((k) => JSON.stringify(x[k] ?? false) === JSON.stringify(y[k] ?? false));
}

/** Le creusement ne s'applique qu'aux rivières qui s'affinent (pas aux failles, falaises ni brumes). */
const carveOff = (st: PathStyle) => !st.taper || !!st.fissure || !!st.cliff || !!st.mist;
