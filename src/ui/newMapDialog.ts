import { createDocument, MAX_MAP_SIZE, MIN_MAP_SIZE } from '../doc/document';
import type { Store } from '../doc/store';
import type { Viewport } from '../render/viewport';
import { maskStore } from '../paint/maskStore';

const PRESETS: { label: string; w: number; h: number }[] = [
  { label: 'Carré 4096 × 4096', w: 4096, h: 4096 },
  { label: 'Carré 8192 × 8192', w: 8192, h: 8192 },
  { label: 'Paysage 4096 × 2048', w: 4096, h: 2048 },
  { label: 'Paysage 8192 × 4096', w: 8192, h: 4096 },
  { label: 'Paysage 16384 × 8192', w: 16384, h: 8192 },
  { label: 'A4 paysage 7016 × 4960 (300 dpi)', w: 7016, h: 4960 },
];

export function setupNewMapDialog(store: Store, viewport: Viewport, onCreated: () => void = () => {}): void {
  const dialog = document.getElementById('new-map-dialog') as HTMLDialogElement;
  const preset = document.getElementById('new-map-preset') as HTMLSelectElement;
  const width = document.getElementById('new-map-width') as HTMLInputElement;
  const height = document.getElementById('new-map-height') as HTMLInputElement;
  const warning = document.getElementById('new-map-warning')!;

  for (const [i, p] of PRESETS.entries()) preset.add(new Option(p.label, String(i)));
  preset.add(new Option('Personnalisé', 'custom'));
  for (const input of [width, height]) {
    input.min = String(MIN_MAP_SIZE);
    input.max = String(MAX_MAP_SIZE);
    input.oninput = () => { preset.value = matchPreset(); };
  }

  const matchPreset = () => {
    const i = PRESETS.findIndex((p) => p.w === Number(width.value) && p.h === Number(height.value));
    return i >= 0 ? String(i) : 'custom';
  };

  preset.onchange = () => {
    const p = PRESETS[Number(preset.value)];
    if (p) { width.value = String(p.w); height.value = String(p.h); }
  };

  document.getElementById('btn-new-map')!.onclick = () => {
    width.value = String(store.doc.width);
    height.value = String(store.doc.height);
    preset.value = matchPreset();
    warning.hidden = false;
    dialog.returnValue = ''; // sinon Échap réutiliserait la réponse précédente
    dialog.showModal();
  };

  dialog.onclose = () => {
    if (dialog.returnValue !== 'create') return;
    const clampSize = (v: string) => Math.round(Math.min(MAX_MAP_SIZE, Math.max(MIN_MAP_SIZE, Number(v) || 8192)));
    maskStore.clear(); // les textures peintes appartiennent à l'ancienne carte
    store.replace(createDocument(clampSize(width.value), clampSize(height.value)));
    viewport.fit();
    onCreated();
  };
}
