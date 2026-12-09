import type { AssetLibrary } from '../assets/library';
import { stampLayerForCategory } from '../doc/stampLayers';
import type { Store } from '../doc/store';
import type { EditorState } from '../editor';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// Curseur de taille logarithmique : 0..1000 ↔ 16..4096 px.
const SIZE_MIN = 16, SIZE_MAX = 4096;
const toSlider = (size: number) => Math.round((Math.log(size / SIZE_MIN) / Math.log(SIZE_MAX / SIZE_MIN)) * 1000);
const fromSlider = (v: number) => Math.round(SIZE_MIN * Math.pow(SIZE_MAX / SIZE_MIN, v / 1000));

export function setupAssetPanel(store: Store, editor: EditorState, library: AssetLibrary): void {
  const toolSelect = $<HTMLButtonElement>('tool-select');
  const toolStamp = $<HTMLButtonElement>('tool-stamp');
  const toolEraser = $<HTMLButtonElement>('tool-eraser');
  const toolLand = $<HTMLButtonElement>('tool-land');
  const toolPath = $<HTMLButtonElement>('tool-path');
  const toolText = $<HTMLButtonElement>('tool-text');
  const toolPaint = $<HTMLButtonElement>('tool-paint');
  const selectHelp = $('select-help');
  const eraserSettings = $('eraser-settings');
  const eraserSize = $<HTMLInputElement>('eraser-size');
  const eraserSizeValue = $('eraser-size-value');
  const eraserActiveOnly = $<HTMLInputElement>('eraser-active-only');
  const category = $<HTMLSelectElement>('asset-category');
  const search = $<HTMLInputElement>('asset-search');
  const grid = $('asset-grid');
  const btnFolder = $<HTMLButtonElement>('asset-folder');
  const btnReconnect = $<HTMLButtonElement>('asset-folder-reconnect');
  const btnForget = $<HTMLButtonElement>('asset-folder-forget');
  const folderInput = $<HTMLInputElement>('asset-folder-input');
  const folderInfo = $('asset-folder-info');
  const size = $<HTMLInputElement>('stamp-size');
  const sizeValue = $('stamp-size-value');
  const rotation = $<HTMLInputElement>('stamp-rotation');
  const rotationValue = $('stamp-rotation-value');
  const flip = $<HTMLInputElement>('stamp-flip');
  const randomize = $<HTMLInputElement>('stamp-random');
  const fill = $<HTMLInputElement>('stamp-fill');
  const randomSettings = $('stamp-random-settings');
  const sizeVar = $<HTMLInputElement>('stamp-sizevar');
  const sizeVarValue = $('stamp-sizevar-value');
  const scatter = $<HTMLInputElement>('stamp-scatter');
  const scatterValue = $('stamp-scatter-value');
  const spacing = $<HTMLInputElement>('stamp-spacing');
  const spacingValue = $('stamp-spacing-value');
  const taper = $<HTMLInputElement>('stamp-taper');

  // --- Outils ---
  toolSelect.onclick = () => editor.setTool('select');
  toolStamp.onclick = () => editor.setTool('stamp');
  toolEraser.onclick = () => editor.setTool('eraser');
  toolLand.onclick = () => editor.setTool('land');
  toolPath.onclick = () => editor.setTool('path');
  toolText.onclick = () => editor.setTool('text');
  toolPaint.onclick = () => editor.setTool('paint');
  eraserSize.oninput = () => editor.setEraser({ radius: fromSlider(Number(eraserSize.value)) });
  eraserActiveOnly.onchange = () => editor.setEraser({ activeLayerOnly: eraserActiveOnly.checked });

  /**
   * Si le calque actif ne peut pas recevoir de tampons, bascule sur le calque le plus adapté :
   * d'abord celui dont le nom correspond à la catégorie, sinon le calque d'éléments le plus proche.
   */
  const ensureStampLayer = (category: string) => {
    const active = editor.activeLayer;
    if (active?.kind === 'stamps' && !active.locked) return;
    const layers = store.doc.layers.filter((l) => l.kind === 'stamps' && !l.locked);
    let target = stampLayerForCategory(store.doc, category);
    if (!target) {
      const all = store.doc.layers;
      const from = active ? all.indexOf(active) : all.length - 1;
      target = [...layers].sort((a, b) => Math.abs(all.indexOf(a) - from) - Math.abs(all.indexOf(b) - from))[0];
    }
    if (target) {
      editor.setActiveLayer(target.id);
      editor.notify(`Calque actif : « ${target.name} »`);
    }
  };

  // --- Liste des assets ---
  const renderCategories = () => {
    const current = category.value;
    category.replaceChildren(new Option('Toutes les catégories', ''));
    const groups: [string, string[]][] = [
      ['Bibliothèque intégrée', [...new Set(library.builtin.map((e) => e.category))]],
      [library.folderName ? `Dossier « ${library.folderName} »` : '', [...new Set(library.folder.map((e) => e.category))]],
    ];
    for (const [label, cats] of groups) {
      if (!cats.length) continue;
      const g = document.createElement('optgroup');
      g.label = label;
      const src = label.startsWith('Biblio') ? 'builtin' : 'folder';
      for (const c of cats) g.appendChild(new Option(c, `${src}:${c}`));
      category.appendChild(g);
    }
    category.value = [...category.options].some((o) => o.value === current) ? current : '';
  };

  const renderGrid = () => {
    const [src, cat] = category.value ? category.value.split(/:(.*)/s) : [null, null];
    const q = search.value.trim().toLowerCase();
    const items = library.entries.filter(
      (e) => (!src || (e.source === src && e.category === cat)) && (!q || e.name.toLowerCase().includes(q) || e.category.toLowerCase().includes(q)),
    );
    grid.replaceChildren();
    for (const e of items) {
      const b = document.createElement('button');
      b.className = 'asset';
      b.title = `${e.name} (${e.category})`;
      b.dataset.key = e.key;
      b.classList.toggle('selected', e.key === editor.stamp.asset);
      const img = document.createElement('img');
      img.src = e.url;
      img.loading = 'lazy';
      img.draggable = false;
      b.appendChild(img);
      b.onclick = () => {
        editor.setStamp({ asset: e.key });
        editor.setTool('stamp');
        ensureStampLayer(e.category);
        void library.load(e.key);
      };
      grid.appendChild(b);
    }
    if (!items.length) grid.innerHTML = '<p class="hint">Aucun élément.</p>';
  };

  category.onchange = renderGrid;
  search.oninput = renderGrid;

  // --- Dossier personnel ---
  btnFolder.onclick = () => (library.canPickFolder ? library.pickFolder() : folderInput.click());
  folderInput.onchange = () => {
    if (folderInput.files) library.loadFileList(folderInput.files);
    folderInput.value = '';
  };
  btnReconnect.onclick = () => library.reconnectFolder();
  btnForget.onclick = () => library.forgetFolder();

  const renderFolder = () => {
    btnReconnect.hidden = library.folderState !== 'needs-permission';
    btnReconnect.textContent = `Reconnecter « ${library.folderName} »`;
    btnForget.hidden = library.folderState === 'none';
    btnFolder.textContent = library.folderState === 'none' ? 'Ajouter mon dossier…' : 'Changer de dossier…';
    folderInfo.textContent =
      library.folderState === 'ready'
        ? `« ${library.folderName} » : ${library.folder.length} images. Ses sous-dossiers deviennent des catégories.`
        : library.folderState === 'needs-permission'
          ? 'Le navigateur demande ta permission pour relire ce dossier.'
          : 'Choisis un dossier de PNG transparents ; ses sous-dossiers deviendront des catégories.';
  };

  library.onChange(() => {
    renderCategories();
    renderGrid();
    renderFolder();
    fill.checked = library.fillInterior;
  });

  // --- Réglages du tampon ---
  size.oninput = () => editor.setStamp({ size: fromSlider(Number(size.value)) });
  rotation.oninput = () => editor.setStamp({ rotation: Number(rotation.value) });
  flip.onchange = () => editor.setStamp({ flipX: flip.checked });
  randomize.onchange = () => editor.setStamp({ randomize: randomize.checked });
  fill.onchange = () => library.setFillInterior(fill.checked);
  sizeVar.oninput = () => editor.setStamp({ sizeVariation: Number(sizeVar.value) });
  scatter.oninput = () => editor.setStamp({ scatter: Number(scatter.value) });
  spacing.oninput = () => editor.setStamp({ spacing: Number(spacing.value) });
  taper.onchange = () => editor.setStamp({ taper: taper.checked });

  let lastAsset: string | null = null;
  const renderEditor = () => {
    toolSelect.classList.toggle('active', editor.tool === 'select');
    toolStamp.classList.toggle('active', editor.tool === 'stamp');
    toolEraser.classList.toggle('active', editor.tool === 'eraser');
    toolLand.classList.toggle('active', editor.tool === 'land');
    toolPath.classList.toggle('active', editor.tool === 'path');
    toolText.classList.toggle('active', editor.tool === 'text');
    toolPaint.classList.toggle('active', editor.tool === 'paint');
    selectHelp.hidden = editor.tool !== 'select';
    eraserSettings.hidden = editor.tool !== 'eraser';
    eraserSize.value = String(toSlider(editor.eraser.radius));
    eraserSizeValue.textContent = `${editor.eraser.radius} px`;
    eraserActiveOnly.checked = editor.eraser.activeLayerOnly;
    const st = editor.stamp;
    size.value = String(toSlider(st.size));
    sizeValue.textContent = `${st.size} px`;
    rotation.value = String(st.rotation);
    rotationValue.textContent = `${st.rotation}°`;
    flip.checked = st.flipX;
    randomize.checked = st.randomize;
    randomSettings.hidden = !st.randomize;
    sizeVar.value = String(st.sizeVariation);
    sizeVarValue.textContent = `± ${Math.round(st.sizeVariation * 100)} %`;
    scatter.value = String(st.scatter);
    scatterValue.textContent = `${Math.round(st.scatter * 100)} %`;
    spacing.value = String(st.spacing);
    spacingValue.textContent = `${Math.round(st.spacing * 100)} %`;
    taper.checked = st.taper;
    if (st.asset !== lastAsset) {
      lastAsset = st.asset;
      grid.querySelectorAll<HTMLElement>('.asset').forEach((b) => b.classList.toggle('selected', b.dataset.key === st.asset));
    }
  };
  editor.onChange(renderEditor);

  fill.checked = library.fillInterior;
  renderCategories();
  renderGrid();
  renderFolder();
  renderEditor();
}
