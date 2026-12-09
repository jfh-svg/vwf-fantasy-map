import type { OverlayState } from '../doc/document';
import { setCommand, type Store } from '../doc/store';
import { isTyping, type Viewport } from '../render/viewport';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const writeOverlay = (doc: { overlay: OverlayState }, v: OverlayState) => {
  doc.overlay = { ...v };
};

export function setupUI(store: Store, viewport: Viewport, stage: HTMLElement): void {
  const btnUndo = $<HTMLButtonElement>('btn-undo');
  const btnRedo = $<HTMLButtonElement>('btn-redo');
  const overlayName = $('overlay-name');
  const overlayFile = $<HTMLInputElement>('overlay-file');
  const overlayRemove = $<HTMLButtonElement>('overlay-remove');
  const overlayVisible = $<HTMLInputElement>('overlay-visible');
  const overlayOpacity = $<HTMLInputElement>('overlay-opacity');
  const overlayOpacityValue = $('overlay-opacity-value');
  const statusZoom = $('status-zoom');
  const statusCursor = $('status-cursor');

  /** Change le croquis via une commande annulable. */
  const changeOverlay = (label: string, patch: Partial<OverlayState>, before = store.doc.overlay) => {
    store.execute(setCommand(label, writeOverlay, { ...before }, { ...store.doc.overlay, ...patch }));
  };

  const loadOverlayFile = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => changeOverlay('Charger le croquis', { src: reader.result as string, name: file.name, visible: true });
    reader.readAsDataURL(file);
  };

  // --- Barre d'outils ---
  btnUndo.onclick = () => store.undo();
  btnRedo.onclick = () => store.redo();
  $('btn-zoom-in').onclick = () => viewport.zoomCenter(1.25);
  $('btn-zoom-out').onclick = () => viewport.zoomCenter(0.8);
  $('btn-zoom-100').onclick = () => viewport.setScaleCentered(1);
  $('btn-fit').onclick = () => viewport.fit();

  // --- Croquis ---
  overlayFile.onchange = () => {
    const file = overlayFile.files?.[0];
    if (file) loadOverlayFile(file);
    overlayFile.value = '';
  };
  overlayRemove.onclick = () => changeOverlay('Retirer le croquis', { src: null, name: '' });
  overlayVisible.onchange = () => changeOverlay('Visibilité du croquis', { visible: overlayVisible.checked });

  // Pendant le glissement : aperçu ; au relâchement : une seule entrée d'historique.
  let opacityStart: OverlayState | null = null;
  overlayOpacity.oninput = () => {
    opacityStart ??= { ...store.doc.overlay };
    store.preview((d) => { d.overlay.opacity = Number(overlayOpacity.value); });
  };
  overlayOpacity.onchange = () => {
    changeOverlay('Opacité du croquis', { opacity: Number(overlayOpacity.value) }, opacityStart ?? store.doc.overlay);
    opacityStart = null;
  };

  // Glisser-déposer d'une image sur la carte.
  stage.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    stage.classList.add('drop-target');
  });
  stage.addEventListener('dragleave', () => stage.classList.remove('drop-target'));
  stage.addEventListener('drop', (e) => {
    e.preventDefault();
    stage.classList.remove('drop-target');
    const file = e.dataTransfer?.files[0];
    if (file) loadOverlayFile(file);
  });

  // --- Raccourcis clavier ---
  window.addEventListener('keydown', (e) => {
    if (isTyping(e)) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (ctrl && key === 'z' && !e.shiftKey) { e.preventDefault(); store.undo(); return; }
    if (ctrl && (key === 'y' || (key === 'z' && e.shiftKey))) { e.preventDefault(); store.redo(); return; }
    if (ctrl || e.altKey) return;
    switch (e.key) {
      case '0': viewport.fit(); break;
      case '1': viewport.setScaleCentered(1); break;
      case '+': case '=': viewport.zoomCenter(1.25); break;
      case '-': viewport.zoomCenter(0.8); break;
      case 'o': case 'O':
        if (store.doc.overlay.src) changeOverlay('Visibilité du croquis', { visible: !store.doc.overlay.visible });
        break;
    }
  });

  // --- Synchronisation de l'interface ---
  const syncDoc = () => {
    const { doc } = store;
    const o = doc.overlay;
    btnUndo.disabled = !store.canUndo;
    btnRedo.disabled = !store.canRedo;
    btnUndo.title = store.undoLabel ? `Annuler : ${store.undoLabel} (Ctrl+Z)` : 'Annuler (Ctrl+Z)';
    btnRedo.title = store.redoLabel ? `Rétablir : ${store.redoLabel} (Ctrl+Y)` : 'Rétablir (Ctrl+Y)';
    $('map-size').textContent = `Carte ${doc.width} × ${doc.height} px`;

    overlayName.textContent = o.src ? o.name : 'Aucun croquis chargé';
    overlayRemove.disabled = !o.src;
    overlayVisible.disabled = !o.src;
    overlayOpacity.disabled = !o.src;
    overlayVisible.checked = o.visible;
    overlayOpacity.value = String(o.opacity);
    overlayOpacityValue.textContent = `${Math.round(o.opacity * 100)} %`;
  };
  store.subscribe(syncDoc);
  syncDoc();

  const syncView = () => {
    statusZoom.textContent = `Zoom ${Math.round(viewport.scale * 1000) / 10} %`;
    const c = viewport.cursor;
    const { width, height } = store.doc;
    statusCursor.textContent =
      c && c.x >= 0 && c.y >= 0 && c.x <= width && c.y <= height ? `x ${Math.round(c.x)} · y ${Math.round(c.y)}` : '';
  };
  viewport.onChange(syncView);
  syncView();
}
