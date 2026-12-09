import type { EditorState } from '../editor';
import { TEXTURES, textureTile } from '../paint/textures';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const SIZE_MIN = 16, SIZE_MAX = 4096;
const toSlider = (v: number) => Math.round((Math.log(v / SIZE_MIN) / Math.log(SIZE_MAX / SIZE_MIN)) * 1000);
const fromSlider = (v: number) => Math.round(SIZE_MIN * Math.pow(SIZE_MAX / SIZE_MIN, v / 1000));

export function setupPaintPanel(editor: EditorState): void {
  const section = $('paint-settings');
  const btnPaint = $<HTMLButtonElement>('paint-mode-paint');
  const btnErase = $<HTMLButtonElement>('paint-mode-erase');
  const size = $<HTMLInputElement>('paint-size');
  const hardness = $<HTMLInputElement>('paint-hardness');
  const strength = $<HTMLInputElement>('paint-strength');

  // Nuancier : un aperçu de chaque texture, regroupé terre / mer.
  const swatches = new Map<string, HTMLButtonElement>();
  for (const domain of ['land', 'sea'] as const) {
    const grid = $(domain === 'land' ? 'paint-swatches-land' : 'paint-swatches-sea');
    for (const def of TEXTURES.filter((t) => t.domain === domain)) {
      const b = document.createElement('button');
      b.className = 'swatch';
      b.title = def.label;
      const thumb = document.createElement('canvas');
      thumb.width = thumb.height = 96;
      thumb.getContext('2d')!.drawImage(textureTile(def.id).canvas, 0, 0, 192, 192, 0, 0, 96, 96);
      const label = document.createElement('span');
      label.textContent = def.label;
      b.append(thumb, label);
      b.onclick = () => editor.setPaint({ texture: def.id });
      grid.appendChild(b);
      swatches.set(def.id, b);
    }
  }

  btnPaint.onclick = () => editor.setPaint({ erase: false });
  btnErase.onclick = () => editor.setPaint({ erase: true });
  size.oninput = () => editor.setPaint({ radius: fromSlider(Number(size.value)) });
  hardness.oninput = () => editor.setPaint({ hardness: Number(hardness.value) });
  strength.oninput = () => editor.setPaint({ strength: Number(strength.value) });

  const render = () => {
    section.hidden = editor.tool !== 'paint';
    if (section.hidden) return;
    const p = editor.paint;
    for (const [id, b] of swatches) b.classList.toggle('active', id === p.texture);
    btnPaint.classList.toggle('active', !p.erase);
    btnErase.classList.toggle('active', p.erase);
    size.value = String(toSlider(p.radius));
    hardness.value = String(p.hardness);
    strength.value = String(p.strength);
    section.querySelector<HTMLElement>('[data-for="radius"]')!.textContent = `${p.radius} px`;
    section.querySelector<HTMLElement>('[data-for="hardness"]')!.textContent = `${Math.round(p.hardness * 100)} %`;
    section.querySelector<HTMLElement>('[data-for="strength"]')!.textContent = `${Math.round(p.strength * 100)} %`;
  };
  editor.onChange(render);
  render();
}
