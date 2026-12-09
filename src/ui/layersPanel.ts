import type { AssetLibrary } from '../assets/library';
import { createLayer, LAYER_KINDS, type Label, type Layer, type LayerKind, type MapPath, type Stamp } from '../doc/document';
import { listOf, moveItemsToLayerCommand, reorderItemsCommand, type Item, type ItemKind } from '../doc/items';
import type { Viewport } from '../render/viewport';
import { addLayerCommand, moveLayerCommand, removeLayerCommand, updateLayerCommand } from '../doc/layers';
import type { Store } from '../doc/store';
import type { EditorState } from '../editor';

const ICONS = {
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  chevron: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  pencil: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
  unlock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>',
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function setupLayersPanel(store: Store, editor: EditorState, library: AssetLibrary, viewport: Viewport): void {
  const list = $<HTMLUListElement>('layer-list');
  const addSelect = $<HTMLSelectElement>('layer-add');
  const btnUp = $<HTMLButtonElement>('layer-up');
  const btnDown = $<HTMLButtonElement>('layer-down');
  const btnDelete = $<HTMLButtonElement>('layer-delete');
  const opacity = $<HTMLInputElement>('layer-opacity');
  const opacityValue = $('layer-opacity-value');

  const findLayer = (id: string) => store.doc.layers.find((l) => l.id === id);
  const indexOf = (id: string) => store.doc.layers.findIndex((l) => l.id === id);

  const update = (layer: Layer, label: string, after: Partial<Layer>) => {
    const before = Object.fromEntries(Object.keys(after).map((k) => [k, layer[k as keyof Layer]]));
    store.execute(updateLayerCommand(label, layer.id, before, after));
  };

  // --- Ajout ---
  for (const [kind, { label }] of Object.entries(LAYER_KINDS)) {
    addSelect.add(new Option(label, kind));
  }
  addSelect.onchange = () => {
    const kind = addSelect.value as LayerKind;
    addSelect.value = '';
    if (!kind) return;
    const active = editor.activeLayerId ? indexOf(editor.activeLayerId) : -1;
    const sameKind = store.doc.layers.filter((l) => l.kind === kind).length;
    const name = sameKind ? `${LAYER_KINDS[kind].label} ${sameKind + 1}` : LAYER_KINDS[kind].label;
    const layer = createLayer(kind, name);
    store.execute(addLayerCommand(layer, active + 1)); // juste au-dessus du calque actif
    editor.setActiveLayer(layer.id);
  };

  // --- Ordre / suppression ---
  const moveActive = (delta: number) => {
    const id = editor.activeLayerId;
    if (!id) return;
    const to = indexOf(id) + delta;
    if (to < 0 || to >= store.doc.layers.length) return;
    store.execute(moveLayerCommand(store.doc, id, to));
  };
  btnUp.onclick = () => moveActive(+1);
  btnDown.onclick = () => moveActive(-1);
  btnDelete.onclick = () => {
    const id = editor.activeLayerId;
    if (!id) return;
    const i = indexOf(id);
    store.execute(removeLayerCommand(store.doc, id));
    // Sélectionne le calque voisin.
    const { layers } = store.doc;
    editor.setActiveLayer(layers[Math.min(i, layers.length - 1)]?.id ?? null);
  };

  // --- Opacité du calque actif ---
  let opacityStart: number | null = null;
  opacity.oninput = () => {
    const layer = editor.activeLayer;
    if (!layer) return;
    opacityStart ??= layer.opacity;
    store.preview(() => { layer.opacity = Number(opacity.value); });
  };
  opacity.onchange = () => {
    const layer = editor.activeLayer;
    if (!layer || opacityStart === null) return;
    store.execute(updateLayerCommand(`Opacité de « ${layer.name} »`, layer.id, { opacity: opacityStart }, { opacity: Number(opacity.value) }));
    opacityStart = null;
  };

  // --- Renommage (double-clic) ---
  /** Pendant la saisie, la liste n'est pas redessinée (sinon le champ disparaîtrait). */
  let renaming = false;
  let lastClick = { id: '', time: 0 };
  const startRename = (layer: Layer, nameEl: HTMLElement) => {
    if (renaming || !nameEl.isConnected) return;
    renaming = true;
    const li = nameEl.closest('li');
    if (li) li.draggable = false; // sinon sélectionner le texte à la souris déplacerait le calque
    const input = document.createElement('input');
    input.type = 'text';
    input.value = layer.name;
    input.className = 'rename';
    nameEl.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      renaming = false;
      const name = input.value.trim();
      if (commit && name && name !== layer.name) update(layer, 'Renommer le calque', { name });
      else render();
    };
    input.onkeydown = (e) => {
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
      e.stopPropagation();
    };
    input.onblur = () => finish(true);
  };

  // --- Glisser-déposer pour réordonner ---
  let dragId: string | null = null;
  /** Élément(s) en cours de glisser depuis la liste dépliée. */
  let dragItem: { layerId: string; kind: ItemKind; id: string } | null = null;
  /** Calques dépliés (affichage seulement). */
  const expanded = new Set<string>();
  const clearDropMarks = () => list.querySelectorAll('.drop-above, .drop-below, .drop-into').forEach((el) => el.classList.remove('drop-above', 'drop-below', 'drop-into'));

  // --- Éléments d'un calque déplié ---
  const pathName = (p: MapPath) => {
    const st = p.style;
    if (st.mist) return st.cloud ? 'Nuages' : 'Brume';
    if (st.cliff) return 'Falaise';
    if (st.fissure) return 'Faille';
    if (st.taper) return 'Rivière';
    if (st.dash.length > 2) return 'Frontière';
    if (st.dash.length === 2) return st.dash[0] < 0.2 ? 'Sentier' : 'Route';
    return p.closed ? 'Contour' : 'Tracé';
  };
  const stampName = (s: Stamp) => library.get(s.asset)?.name ?? s.asset.split('/').pop()!.replace(/\.[a-z]+$/i, '');
  const centerOf = (kind: ItemKind, item: Item) => {
    if (kind !== 'paths') return { x: (item as Stamp).x, y: (item as Stamp).y };
    const pts = (item as MapPath).points;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  };
  /** Ordre affiché (du dessus vers le dessous) des éléments d'une catégorie. */
  const displayed = (layer: Layer, kind: ItemKind): Item[] => {
    const items = [...listOf(layer, kind)];
    if (kind === 'stamps' && layer.depthSort) {
      // Rangement automatique : ce qui est plus bas sur la carte passe devant.
      const rank = new Map(items.map((s, i) => [s.id, i]));
      return items.sort((a, b) => depthKey(b as Stamp) - depthKey(a as Stamp) || rank.get(b.id)! - rank.get(a.id)!);
    }
    return items.reverse();
  };
  const depthKey = (s: Stamp) => s.y + s.size / 2;

  /** Réordonne : `id` déposé avant (au-dessus de) `targetId` dans l'ordre affiché, ou en bas si null. */
  const reorder = (layer: Layer, kind: ItemKind, id: string, targetId: string | null) => {
    const shown = displayed(layer, kind).map((i) => i.id).filter((x) => x !== id);
    const at = targetId ? shown.indexOf(targetId) : shown.length;
    shown.splice(at < 0 ? shown.length : at, 0, id);
    const order = shown.reverse(); // ordre de la liste : du dessous vers le dessus
    const manual = kind === 'stamps' && layer.depthSort;
    if (order.join() === listOf(layer, kind).map((i) => i.id).join() && !manual) return;
    store.execute(reorderItemsCommand(manual ? 'Ordre manuel des tampons' : 'Réordonner', store.doc, layer.id, kind, order, manual ? false : undefined));
    if (manual) editor.notify(`« ${layer.name} » passe en ordre manuel (case « Profondeur auto » pour revenir au rangement automatique).`);
  };

  function renderItems(layer: Layer): HTMLElement {
    const box = document.createElement('li');
    box.className = 'layer-items';
    if (layer.stamps.length) {
      const opt = document.createElement('label');
      opt.className = 'depth-opt';
      opt.title = 'Automatique : les tampons plus bas sur la carte passent devant (relief, forêts). Décoché : ordre de la liste.';
      opt.innerHTML = '<input type="checkbox"> Profondeur auto';
      const cb = opt.querySelector('input')!;
      cb.checked = layer.depthSort;
      cb.disabled = layer.locked;
      cb.onchange = () => {
        const on = cb.checked;
        // Passer en manuel garde l'affichage : la liste est d'abord rangée dans l'ordre de profondeur actuel.
        const order = on ? listOf(layer, 'stamps').map((s) => s.id) : displayed(layer, 'stamps').map((s) => s.id).reverse();
        store.execute(reorderItemsCommand(on ? 'Profondeur automatique' : 'Ordre manuel des tampons', store.doc, layer.id, 'stamps', order, on));
      };
      box.appendChild(opt);

      const sh = document.createElement('label');
      sh.className = 'depth-opt';
      sh.title = "Ombre douce au pied de chaque tampon, pour l'ancrer dans le décor.";
      sh.innerHTML = '<input type="checkbox"> Ombres de contact';
      const shCb = sh.querySelector('input')!;
      shCb.checked = layer.contactShadow === true;
      shCb.disabled = layer.locked;
      shCb.onchange = () => {
        const on = shCb.checked;
        store.execute(updateLayerCommand(on ? 'Ombres de contact' : 'Sans ombres de contact', layer.id, { contactShadow: !on }, { contactShadow: on }));
      };
      box.appendChild(sh);
    }
    const ul = document.createElement('ul');
    // Du dessus vers le dessous : textes, tampons, tracés (comme à l'affichage).
    for (const kind of ['labels', 'stamps', 'paths'] as ItemKind[]) {
      for (const item of displayed(layer, kind)) {
        const row = document.createElement('li');
        row.className = 'item';
        row.classList.toggle('selected', editor.isSelected(layer.id, item.id));
        row.draggable = !layer.locked;
        let icon = '', name = '';
        if (kind === 'stamps') {
          const s = item as Stamp;
          const url = library.get(s.asset)?.url;
          icon = url ? `<img src="${url}" alt="">` : '<span class="ph">▲</span>';
          name = stampName(s);
        } else if (kind === 'labels') {
          icon = '<span class="ph">T</span>';
          name = (item as Label).text.replace(/\s+/g, ' ');
        } else {
          const p = item as MapPath;
          icon = `<span class="ph swatch" style="background:${p.style.color}"></span>`;
          name = pathName(p);
        }
        // Le texte d'un nom posé sur la carte n'est pas traduit (types de tracés et noms de tampons, si).
        row.innerHTML = `${icon}<span class="iname"${kind === 'labels' ? ' data-no-i18n' : ''}></span>`;
        row.querySelector('.iname')!.textContent = name;
        row.title = 'Clic : sélectionner (Ctrl/Maj : ajouter) · Double-clic : centrer la vue · Glisser : réordonner ou changer de calque';

        row.onclick = (e) => {
          editor.setActiveLayer(layer.id);
          if (editor.tool !== 'select' && editor.tool !== 'text') editor.setTool('select');
          const me = { layerId: layer.id, id: item.id };
          if (e.ctrlKey || e.metaKey || e.shiftKey) {
            const sel = editor.isSelected(layer.id, item.id)
              ? editor.selection.filter((x) => !(x.layerId === layer.id && x.id === item.id))
              : [...editor.selection, me];
            editor.setSelection(sel);
          } else editor.setSelection([me]);
        };
        row.ondblclick = () => { const c = centerOf(kind, item); viewport.centerOn(c.x, c.y); };

        row.ondragstart = (e) => {
          e.stopPropagation();
          dragItem = { layerId: layer.id, kind, id: item.id };
          e.dataTransfer!.effectAllowed = 'move';
          e.dataTransfer!.setData('text/plain', item.id);
          row.classList.add('dragging');
        };
        row.ondragend = () => { dragItem = null; row.classList.remove('dragging'); clearDropMarks(); };
        row.ondragover = (e) => {
          const d = dragItem;
          if (!d || d.layerId !== layer.id || d.kind !== kind || d.id === item.id) return;
          e.preventDefault();
          e.stopPropagation();
          const r = row.getBoundingClientRect();
          clearDropMarks();
          row.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-above' : 'drop-below');
        };
        row.ondrop = (e) => {
          const d = dragItem;
          if (!d || d.layerId !== layer.id || d.kind !== kind) return;
          e.preventDefault();
          e.stopPropagation();
          const above = row.classList.contains('drop-above');
          clearDropMarks();
          if (d.id === item.id) return;
          const shown = displayed(layer, kind).map((i) => i.id).filter((x) => x !== d.id);
          const i = shown.indexOf(item.id);
          reorder(layer, kind, d.id, above ? item.id : shown[i + 1] ?? null);
        };
        ul.appendChild(row);
      }
    }
    box.appendChild(ul);
    return box;
  }

  // --- Rendu de la liste (le calque du haut est affiché en premier) ---
  function render(): void {
    if (renaming) return;
    list.replaceChildren();
    const active = editor.activeLayerId;
    for (const layer of [...store.doc.layers].reverse()) {
      const li = document.createElement('li');
      li.className = 'layer';
      li.classList.toggle('active', layer.id === active);
      li.classList.toggle('is-hidden', !layer.visible);
      li.classList.toggle('is-locked', layer.locked);
      li.draggable = true;
      li.innerHTML = `
        <button class="icon fold" title="Déplier : voir et réordonner les éléments du calque">${ICONS.chevron}</button>
        <button class="icon eye" title="Afficher / masquer">${layer.visible ? ICONS.eye : ICONS.eyeOff}</button>
        <span class="kind" title="${LAYER_KINDS[layer.kind].label}">${LAYER_KINDS[layer.kind].icon}</span>
        <span class="name"></span>
        <button class="icon rename" title="Renommer (double-clic sur le nom, ou F2)">${ICONS.pencil}</button>
        <button class="icon lock" title="Verrouiller">${layer.locked ? ICONS.lock : ICONS.unlock}</button>`;
      const nameEl = li.querySelector<HTMLElement>('.name')!;
      nameEl.textContent = layer.name;
      nameEl.title = 'Double-clic pour renommer';

      const count = layer.stamps.length + layer.paths.length + layer.labels.length;
      const fold = li.querySelector<HTMLButtonElement>('.fold')!;
      li.classList.toggle('open', expanded.has(layer.id));
      fold.disabled = !count;
      fold.title = count ? `${count} élément${count > 1 ? 's' : ''} — cliquer pour ${expanded.has(layer.id) ? 'replier' : 'déplier'}` : 'Calque vide';
      fold.onclick = (e) => {
        e.stopPropagation();
        if (expanded.has(layer.id)) expanded.delete(layer.id); else expanded.add(layer.id);
        render();
      };

      li.dataset.id = layer.id;
      // Double-clic détecté à la main : le premier clic active le calque et redessine la liste,
      // le second tombe sur un nouvel élément et le navigateur ne verrait pas de double-clic.
      li.onclick = (e) => {
        const now = performance.now();
        const double = lastClick.id === layer.id && now - lastClick.time < 450;
        lastClick = { id: layer.id, time: double ? 0 : now };
        if (double && (e.target as HTMLElement).closest('.name')) startRename(layer, nameEl);
        else editor.setActiveLayer(layer.id);
      };
      li.querySelector<HTMLButtonElement>('.rename')!.onclick = (e) => {
        e.stopPropagation();
        editor.setActiveLayer(layer.id);
        renameActive();
      };
      li.querySelector<HTMLButtonElement>('.eye')!.onclick = (e) => {
        e.stopPropagation();
        update(layer, layer.visible ? 'Masquer le calque' : 'Afficher le calque', { visible: !layer.visible });
      };
      li.querySelector<HTMLButtonElement>('.lock')!.onclick = (e) => {
        e.stopPropagation();
        update(layer, layer.locked ? 'Déverrouiller le calque' : 'Verrouiller le calque', { locked: !layer.locked });
      };

      li.ondragstart = (e) => {
        dragId = layer.id;
        e.dataTransfer!.effectAllowed = 'move';
        e.dataTransfer!.setData('text/plain', layer.id);
        li.classList.add('dragging');
      };
      li.ondragend = () => { dragId = null; li.classList.remove('dragging'); clearDropMarks(); };
      li.ondragover = (e) => {
        if (dragItem) {
          if (dragItem.layerId === layer.id || layer.locked) return;
          e.preventDefault();
          clearDropMarks();
          li.classList.add('drop-into');
          return;
        }
        if (!dragId || dragId === layer.id) return;
        e.preventDefault();
        const r = li.getBoundingClientRect();
        const above = e.clientY < r.top + r.height / 2;
        clearDropMarks();
        li.classList.add(above ? 'drop-above' : 'drop-below');
      };
      li.ondragleave = () => li.classList.remove('drop-into');
      li.ondrop = (e) => {
        e.preventDefault();
        if (dragItem) {
          const d = dragItem;
          clearDropMarks();
          if (d.layerId === layer.id || layer.locked) return;
          // Glisser un élément sélectionné emporte toute la sélection de son calque.
          const ids = editor.isSelected(d.layerId, d.id) ? editor.selectionByLayer().get(d.layerId) ?? [d.id] : [d.id];
          store.execute(moveItemsToLayerCommand(store.doc, d.layerId, ids, layer.id));
          editor.setActiveLayer(layer.id);
          editor.setSelection(ids.map((id) => ({ layerId: layer.id, id })));
          return;
        }
        const id = dragId;
        const above = li.classList.contains('drop-above');
        clearDropMarks();
        if (!id || id === layer.id) return;
        // Calcule l'index final dans le tableau (bas → haut) sans le calque déplacé.
        const rest = store.doc.layers.filter((l) => l.id !== id);
        const target = rest.findIndex((l) => l.id === layer.id);
        const to = above ? target + 1 : target;
        if (to !== indexOf(id)) store.execute(moveLayerCommand(store.doc, id, to));
        editor.setActiveLayer(id);
      };
      list.appendChild(li);
      if (expanded.has(layer.id) && count) list.appendChild(renderItems(layer));
    }

    const layer = editor.activeLayer;
    const i = layer ? indexOf(layer.id) : -1;
    btnUp.disabled = !layer || i === store.doc.layers.length - 1;
    btnDown.disabled = !layer || i <= 0;
    btnDelete.disabled = !layer;
    opacity.disabled = !layer;
    opacity.value = String(layer?.opacity ?? 1);
    opacityValue.textContent = layer ? `${Math.round(layer.opacity * 100)} %` : '';
  }

  // Un seul rendu par image (les aperçus pendant un glisser sur la carte modifient le document en continu).
  let queued = false;
  let lastSel = '';
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const scroll = [...list.querySelectorAll<HTMLElement>('.layer-items ul')].map((u) => u.scrollTop);
      render();
      list.querySelectorAll<HTMLElement>('.layer-items ul').forEach((u, i) => { u.scrollTop = scroll[i] ?? 0; });
      // Sélection faite sur la carte : on montre l'élément dans la liste.
      const sel = editor.selection.map((x) => x.id).join();
      if (sel !== lastSel) {
        lastSel = sel;
        list.querySelector('.item.selected')?.scrollIntoView({ block: 'nearest' });
      }
    });
  };
  /** Renomme le calque actif (bouton crayon, F2). */
  function renameActive(): void {
    if (renaming) return;
    render();
    const layer = editor.activeLayer;
    const el = layer && list.querySelector<HTMLElement>(`li[data-id="${layer.id}"] .name`);
    if (layer && el) startRename(layer, el);
  }
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'F2' || renaming) return;
    if ((e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable="true"]')) return;
    e.preventDefault();
    renameActive();
  });
  store.subscribe(schedule);
  editor.onChange(schedule);
  library.onChange(schedule);
  render();

  // Pour la console de débogage.
  Object.assign(window, { findLayer });
}
