const KEY = 'panel-width';
const MIN = 260;
const MAX = 600;

/** Permet d'élargir / rétrécir le panneau de droite ; la largeur est mémorisée. */
export function setupPanelResizer(): void {
  const handle = document.getElementById('panel-resizer')!;
  const root = document.documentElement;
  const apply = (w: number) => root.style.setProperty('--panel-width', `${Math.min(MAX, Math.max(MIN, w))}px`);

  const saved = Number(localStorage.getItem(KEY));
  if (saved) apply(saved);

  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('dragging');
    const move = (ev: PointerEvent) => apply(window.innerWidth - ev.clientX);
    const up = () => {
      handle.classList.remove('dragging');
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      localStorage.setItem(KEY, String(document.getElementById('panel')!.getBoundingClientRect().width));
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  });
  handle.addEventListener('dblclick', () => { apply(320); localStorage.removeItem(KEY); });
}
