import type { Application } from 'pixi.js';
import type { Store } from '../doc/store';
import type { EditorState } from '../editor';
import { exportMap, exportSize, type ExportOptions } from '../io/exporter';
import { downloadBlob, formatSize, type FileManager } from '../io/fileManager';
import type { MapRenderer } from '../render/renderer';
import { isTyping } from '../render/viewport';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

interface SavePickerWindow { showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle> }

/** Boutons Ouvrir / Enregistrer / Exporter, raccourcis, titre de la fenêtre et fenêtre d'export. */
export function setupFileUI(files: FileManager, store: Store, editor: EditorState, app: Application, renderer: MapRenderer, stage: HTMLElement): void {
  const fileLabel = $('file-name');
  $('btn-open').onclick = () => files.open();
  $('btn-save').onclick = () => files.save();
  $('btn-save-as').onclick = () => files.saveAs();
  $('btn-export').onclick = () => openExport();

  const renderTitle = () => {
    const name = files.fileName ?? 'Sans titre';
    fileLabel.textContent = `${name}${files.dirty ? ' •' : ''}`;
    fileLabel.title = files.dirty ? 'Modifications non enregistrées dans le fichier' : 'Enregistré';
    document.title = `${name}${files.dirty ? ' •' : ''} — VWF Fantasy Map`;
  };
  files.onChange(renderTitle);
  renderTitle();

  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); void (e.shiftKey ? files.saveAs() : files.save()); }
    else if (k === 'o') { e.preventDefault(); void files.open(); }
    else if (k === 'e' && !isTyping(e)) { e.preventDefault(); openExport(); }
  });

  // Glisser-déposer un fichier .carte sur la carte.
  stage.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files[0];
    if (file && /\.(carte|json)$/i.test(file.name)) void files.load(file, null);
  });

  // ---------- Export ----------
  const dialog = $<HTMLDialogElement>('export-dialog');
  const scale = $<HTMLSelectElement>('export-scale');
  const format = $<HTMLSelectElement>('export-format');
  const overlay = $<HTMLInputElement>('export-overlay');
  const info = $('export-info');
  const progress = $<HTMLProgressElement>('export-progress');
  const go = $<HTMLButtonElement>('export-go');
  const cancel = $<HTMLButtonElement>('export-cancel');
  let busy = false;

  const refresh = () => {
    const s = exportSize(store.doc, Number(scale.value));
    info.textContent = s.ok
      ? `Image de ${s.width} × ${s.height} px. Le rendu se fait par tuiles ; une grande image peut prendre un moment.`
      : `${s.width} × ${s.height} px : trop grand pour le navigateur. Choisis une taille plus petite.`;
    go.disabled = busy || !s.ok;
  };

  function openExport(): void {
    if (busy) return;
    const { width: w, height: h } = store.doc;
    scale.replaceChildren(
      ...[1, 0.75, 0.5, 0.25].map((k) => new Option(`${Math.round(k * 100)} % — ${Math.round(w * k)} × ${Math.round(h * k)} px`, String(k))),
    );
    overlay.disabled = !store.doc.overlay.src;
    progress.hidden = true;
    refresh();
    dialog.showModal();
  }
  scale.onchange = refresh;
  dialog.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });

  go.onclick = async () => {
    const opts: ExportOptions = { scale: Number(scale.value), format: format.value as 'png' | 'jpeg', includeOverlay: overlay.checked };
    const ext = opts.format === 'png' ? 'png' : 'jpg';
    const base = (files.fileName ?? 'carte').replace(/\.(carte|json)$/i, '');
    const name = `${base}.${ext}`;

    // Choisir l'emplacement d'abord (le navigateur exige que ce soit juste après le clic).
    const picker = (window as unknown as SavePickerWindow).showSaveFilePicker;
    let handle: FileSystemFileHandle | null = null;
    if (picker) {
      try {
        handle = await picker({
          suggestedName: name,
          types: [{ description: 'Image', accept: { [opts.format === 'png' ? 'image/png' : 'image/jpeg']: [`.${ext}`] } }],
        });
      } catch {
        return; // annulé
      }
    }

    busy = true;
    go.disabled = cancel.disabled = true;
    progress.hidden = false;
    progress.value = 0;
    const t0 = performance.now();
    try {
      const blob = await exportMap(app, renderer, store.doc, opts, (done, total) => {
        progress.value = done / total;
        info.textContent = `Rendu de la tuile ${done} / ${total}…`;
      });
      info.textContent = 'Écriture du fichier…';
      if (handle) {
        const wr = await handle.createWritable();
        await wr.write(blob);
        await wr.close();
      } else {
        downloadBlob(blob, name);
      }
      editor.notify(`Image exportée : ${handle?.name ?? name} (${formatSize(blob.size)}, ${((performance.now() - t0) / 1000).toFixed(1)} s).`);
      dialog.close();
    } catch (err) {
      console.error(err);
      info.textContent = `Échec de l'export : ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      busy = false;
      cancel.disabled = false;
      progress.hidden = true;
      refresh();
    }
  };
}
