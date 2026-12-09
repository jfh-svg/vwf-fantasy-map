import { BUILTIN_FONTS, SYSTEM_FONTS, type FontRegistry } from '../assets/fonts';
import { LABEL_PRESETS, labelPreset, type Label, type LabelStyle } from '../doc/document';
import { updateItemsCommand } from '../doc/items';
import type { Store } from '../doc/store';
import type { EditorState } from '../editor';
import type { MapRenderer } from '../render/renderer';
import { createStyleBinder } from './styleBinder';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const SIZE_MIN = 12, SIZE_MAX = 1500;
const toSlider = (v: number) => Math.round((Math.log(v / SIZE_MIN) / Math.log(SIZE_MAX / SIZE_MIN)) * 1000);
const fromSlider = (v: number) => Math.round(SIZE_MIN * Math.pow(SIZE_MAX / SIZE_MIN, v / 1000));

export function setupTextPanel(store: Store, editor: EditorState, fonts: FontRegistry, renderer: MapRenderer): void {
  const section = $('text-settings');
  const textRow = $('label-text-row');
  const text = $<HTMLTextAreaElement>('label-text');
  const font = $<HTMLSelectElement>('label-font');
  const fontFile = $<HTMLInputElement>('label-font-file');
  const inputs = {
    size: $<HTMLInputElement>('label-size'),
    color: $<HTMLInputElement>('label-color'),
    haloColor: $<HTMLInputElement>('label-halo-color'),
    haloWidth: $<HTMLInputElement>('label-halo'),
    letterSpacing: $<HTMLInputElement>('label-spacing'),
    curve: $<HTMLInputElement>('label-curve'),
    opacity: $<HTMLInputElement>('label-opacity'),
    bold: $<HTMLInputElement>('label-bold'),
    italic: $<HTMLInputElement>('label-italic'),
    uppercase: $<HTMLInputElement>('label-upper'),
  };

  const binder = createStyleBinder<LabelStyle>({ store, editor, kind: 'labels', setDefault: (p) => editor.setLabelStyle(p) });

  binder.bind(font, 'font', () => font.value, 'Police');
  binder.bind(inputs.size, 'size', () => fromSlider(Number(inputs.size.value)), 'Taille du texte');
  binder.bind(inputs.color, 'color', () => inputs.color.value, 'Couleur du texte');
  binder.bind(inputs.haloColor, 'haloColor', () => inputs.haloColor.value, 'Couleur du contour');
  binder.bind(inputs.haloWidth, 'haloWidth', () => Number(inputs.haloWidth.value), 'Contour du texte');
  binder.bind(inputs.letterSpacing, 'letterSpacing', () => Number(inputs.letterSpacing.value), 'Espacement des lettres');
  binder.bind(inputs.curve, 'curve', () => Number(inputs.curve.value), 'Courbure du texte');
  binder.bind(inputs.opacity, 'opacity', () => Number(inputs.opacity.value), 'Opacité du texte');
  binder.bind(inputs.bold, 'bold', () => inputs.bold.checked, 'Gras');
  binder.bind(inputs.italic, 'italic', () => inputs.italic.checked, 'Italique');
  binder.bind(inputs.uppercase, 'uppercase', () => inputs.uppercase.checked, 'Majuscules');

  // --- Hiérarchie : presets Royaume / Région / Ville… (taille adaptée à la carte) ---
  const presets = $('label-presets');
  const scale = () => Math.max(store.doc.width, store.doc.height) / 8192;
  for (const [id, p] of Object.entries(LABEL_PRESETS)) {
    const b = document.createElement('button');
    b.textContent = p.label;
    b.onclick = () => binder.apply(labelPreset(id, scale())!, `Style « ${p.label} »`);
    presets.appendChild(b);
  }

  // --- Texte sur tracé : revenir à un texte droit ---
  const straight = $<HTMLButtonElement>('label-straight');
  straight.onclick = () => {
    const byLayer = new Map<string, { id: string; before: Partial<Label>; after: Partial<Label> }[]>();
    for (const t of binder.targets()) {
      const l = t.item as Label;
      if (!l.path) continue;
      if (!byLayer.has(t.layerId)) byLayer.set(t.layerId, []);
      byLayer.get(t.layerId)!.push({ id: l.id, before: { path: l.path }, after: { path: undefined } });
    }
    for (const [layerId, changes] of byLayer) store.execute(updateItemsCommand('Texte droit', layerId, changes));
  };

  // --- Texte du label sélectionné (un seul) ---
  let textStart: string | null = null;
  text.oninput = () => {
    const t = binder.targets();
    if (t.length !== 1) return;
    const label = t[0].item as { text: string };
    textStart ??= label.text;
    store.preview(() => { label.text = text.value; });
  };
  text.onchange = () => {
    const t = binder.targets();
    if (t.length !== 1 || textStart === null) return;
    const label = t[0].item as { id: string; text: string };
    const after = label.text;
    label.text = textStart;
    if (after.trim() && after !== textStart) {
      store.execute(updateItemsCommand('Modifier le texte', t[0].layerId, [{ id: label.id, before: { text: textStart }, after: { text: after } }]));
    } else store.preview(() => {});
    textStart = null;
  };

  // --- Polices ---
  const renderFonts = () => {
    const current = font.value;
    font.replaceChildren();
    const group = (label: string, names: string[]) => {
      if (!names.length) return;
      const g = document.createElement('optgroup');
      g.label = label;
      for (const n of names) {
        const o = new Option(n, n);
        o.style.fontFamily = `"${n}"`;
        g.appendChild(o);
      }
      font.appendChild(g);
    };
    group('Fournies', BUILTIN_FONTS);
    group('Mes polices', fonts.user);
    group('Système', SYSTEM_FONTS);
    if (current) font.value = current;
  };
  $('label-font-add').onclick = () => fontFile.click();
  fontFile.onchange = async () => {
    const file = fontFile.files?.[0];
    fontFile.value = '';
    if (!file) return;
    const name = await fonts.addFile(file);
    renderer.refreshFonts();
    binder.apply({ font: name }, 'Police');
    editor.notify(`Police « ${name} » ajoutée.`);
  };
  fonts.onChange(() => { renderFonts(); renderer.refreshFonts(); render(); });

  // --- Affichage ---
  const fmt = (el: string, v: string) => { const s = section.querySelector<HTMLElement>(`[data-for="${el}"]`); if (s) s.textContent = v; };
  function render(): void {
    const t = binder.targets();
    section.hidden = !(editor.tool === 'text' || (editor.tool === 'select' && t.length > 0));
    if (section.hidden) return;
    const st = (t[0]?.item.style as LabelStyle | undefined) ?? editor.labelStyle;
    textRow.hidden = t.length !== 1;
    straight.hidden = !t.some((x) => (x.item as Label).path);
    inputs.curve.disabled = t.length > 0 && t.every((x) => (x.item as Label).path);
    const sc = scale();
    [...presets.children].forEach((b, i) => {
      const p = labelPreset(Object.keys(LABEL_PRESETS)[i], sc)!;
      b.classList.toggle('active', (Object.keys(p) as (keyof LabelStyle)[]).every((k) => p[k] === st[k]));
    });
    if (t.length === 1 && document.activeElement !== text) text.value = (t[0].item as { text: string }).text;
    if (document.activeElement !== font) font.value = st.font;
    inputs.size.value = String(toSlider(st.size));
    inputs.color.value = st.color;
    inputs.haloColor.value = st.haloColor;
    inputs.haloWidth.value = String(st.haloWidth);
    inputs.letterSpacing.value = String(st.letterSpacing);
    inputs.curve.value = String(st.curve);
    inputs.opacity.value = String(st.opacity);
    inputs.bold.checked = st.bold;
    inputs.italic.checked = st.italic;
    inputs.uppercase.checked = st.uppercase;
    fmt('size', `${st.size} px`);
    fmt('haloWidth', `${st.haloWidth} px`);
    fmt('letterSpacing', `${Math.round(st.letterSpacing * 100)} %`);
    fmt('curve', `${st.curve}°`);
    fmt('opacity', `${Math.round(st.opacity * 100)} %`);
  }
  editor.onChange(render);
  store.subscribe(render);
  renderFonts();
  render();
}
