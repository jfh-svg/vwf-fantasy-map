import { run } from '../assets/handleStore';
import type { MapDocument } from '../doc/document';
import type { Store } from '../doc/store';
import type { EditorState } from '../editor';
import { maskStore } from '../paint/maskStore';
import type { Viewport } from '../render/viewport';
import { normalizeDocument, parseMap, serializeMap } from './serialize';

const AUTOSAVE_KEY = 'autosave';
const AUTOSAVE_DELAY = 4000;
const EXT = '.carte';

interface SaveFilePickerWindow {
  showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]>;
}
const w = window as unknown as SaveFilePickerWindow;
const pickerTypes = [{ description: 'Carte', accept: { 'application/json': [EXT] } }];

interface AutosaveEntry {
  doc: MapDocument;
  masks: { layerId: string; textureId: string; blob: Blob }[];
  fileName: string | null;
  handle: FileSystemFileHandle | null;
  dirty: boolean;
  savedAt: number;
}

type Listener = () => void;

/** Ouverture / enregistrement des fichiers .carte, et sauvegarde automatique dans le navigateur. */
export class FileManager {
  fileName: string | null = null;
  private handle: FileSystemFileHandle | null = null;
  private savedRevision = 0;
  private autosaveTimer = 0;
  private listeners = new Set<Listener>();

  constructor(private store: Store, private editor: EditorState, private viewport: Viewport) {
    store.subscribe(() => {
      this.emit();
      this.scheduleAutosave();
    });
    // Prévenir avant de fermer si la dernière modification n'est pas encore sauvegardée automatiquement.
    window.addEventListener('beforeunload', (e) => {
      if (this.autosaveTimer) e.preventDefault();
    });
  }

  get dirty(): boolean {
    return this.store.revision !== this.savedRevision;
  }

  onChange(fn: Listener): void { this.listeners.add(fn); }

  // ---------- Fichiers ----------

  async save(): Promise<void> {
    if (!this.handle) return this.saveAs();
    try {
      if ((await this.handle.queryPermission({ mode: 'readwrite' })) !== 'granted') {
        if ((await this.handle.requestPermission({ mode: 'readwrite' })) !== 'granted') return;
      }
      await this.writeTo(this.handle);
    } catch (err) {
      this.fail("Impossible d'enregistrer", err);
    }
  }

  async saveAs(): Promise<void> {
    const suggested = this.fileName ?? `carte${EXT}`;
    if (w.showSaveFilePicker) {
      let handle: FileSystemFileHandle;
      try {
        handle = await w.showSaveFilePicker({ suggestedName: suggested, types: pickerTypes });
      } catch {
        return; // annulé
      }
      try {
        await this.writeTo(handle);
        this.handle = handle;
        this.fileName = handle.name;
        this.emit();
      } catch (err) {
        this.fail("Impossible d'enregistrer", err);
      }
      return;
    }
    // Repli : téléchargement.
    const blob = await serializeMap(this.store.doc, await maskStore.exportMasks());
    downloadBlob(blob, suggested);
    this.markSaved(suggested);
  }

  async open(): Promise<void> {
    if (w.showOpenFilePicker) {
      let handle: FileSystemFileHandle;
      try {
        [handle] = await w.showOpenFilePicker({ types: pickerTypes });
      } catch {
        return;
      }
      await this.load(await handle.getFile(), handle);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = `${EXT},.json`;
    input.onchange = () => { const f = input.files?.[0]; if (f) void this.load(f, null); };
    input.click();
  }

  /** Charge un fichier .carte (bouton Ouvrir ou glisser-déposer). */
  async load(file: File, handle: FileSystemFileHandle | null): Promise<void> {
    if (this.dirty && !confirm('La carte actuelle a des modifications non enregistrées. Ouvrir quand même ?')) return;
    try {
      const { doc, masks } = await parseMap(await file.text());
      await this.applyLoaded(doc, masks);
      this.handle = handle;
      this.markSaved(file.name);
      this.editor.notify(`« ${file.name} » ouverte.`);
    } catch (err) {
      this.fail("Impossible d'ouvrir ce fichier", err);
    }
  }

  /** Après « Nouvelle carte » : plus de fichier associé. */
  detach(): void {
    this.handle = null;
    this.fileName = null;
    this.savedRevision = this.store.revision;
    this.emit();
  }

  private async writeTo(handle: FileSystemFileHandle): Promise<void> {
    const blob = await serializeMap(this.store.doc, await maskStore.exportMasks());
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    this.markSaved(handle.name);
    this.editor.notify(`Carte enregistrée dans « ${handle.name} » (${formatSize(blob.size)}).`);
  }

  private markSaved(name: string): void {
    this.fileName = name;
    this.savedRevision = this.store.revision;
    this.emit();
    this.scheduleAutosave();
  }

  private async applyLoaded(doc: MapDocument, masks: AutosaveEntry['masks']): Promise<void> {
    maskStore.clear();
    this.store.replace(doc);
    for (const m of masks) await maskStore.importMask(m.layerId, m.textureId, m.blob, doc.width, doc.height);
    this.viewport.fit();
  }

  // ---------- Sauvegarde automatique (IndexedDB) ----------

  private scheduleAutosave(): void {
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = window.setTimeout(() => void this.autosave(), AUTOSAVE_DELAY);
  }

  /** Enregistre la session tout de suite (ex. juste avant un rechargement de la page). */
  async saveSessionNow(): Promise<void> {
    clearTimeout(this.autosaveTimer);
    await this.autosave();
  }

  private async autosave(): Promise<void> {
    try {
      const entry: AutosaveEntry = {
        doc: structuredClone(this.store.doc),
        masks: await maskStore.exportMasks(),
        fileName: this.fileName,
        handle: this.handle,
        dirty: this.dirty,
        savedAt: Date.now(),
      };
      await run('readwrite', (s) => s.put(entry, AUTOSAVE_KEY));
    } catch (err) {
      console.warn('Sauvegarde automatique impossible', err);
    } finally {
      this.autosaveTimer = 0;
    }
  }

  /** Au démarrage : reprend la dernière session. Retourne true si une session a été restaurée. */
  async restoreAutosave(): Promise<boolean> {
    let entry: AutosaveEntry | undefined;
    try {
      entry = await run<AutosaveEntry | undefined>('readonly', (s) => s.get(AUTOSAVE_KEY));
      if (!entry) return false;
      await this.applyLoaded(normalizeDocument(entry.doc), entry.masks);
    } catch (err) {
      // Une session corrompue ne doit pas bloquer le logiciel à chaque lancement.
      console.error('Session précédente illisible', err);
      await run('readwrite', (s) => s.delete(AUTOSAVE_KEY)).catch(() => undefined);
      this.editor.notify('La session précédente était illisible : nouvelle carte.');
      return false;
    }
    this.handle = entry.handle;
    this.fileName = entry.fileName;
    // Si la session avait des modifications non enregistrées dans le fichier, on le signale.
    this.savedRevision = entry.dirty ? -1 : this.store.revision;
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = 0;
    this.emit();
    this.editor.notify('Session précédente restaurée.');
    return true;
  }

  private fail(message: string, err: unknown): void {
    console.error(message, err);
    alert(`${message} :\n${err instanceof Error ? err.message : String(err)}`);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function formatSize(bytes: number): string {
  return bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} Mo` : `${Math.max(1, Math.round(bytes / 1e3))} Ko`;
}
