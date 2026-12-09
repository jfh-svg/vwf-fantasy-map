import { CanvasSource, Texture } from 'pixi.js';
import { clearFolderHandle, loadFolderHandle, saveFolderHandle } from './handleStore';
import { BUILTIN } from './builtinAssets';
import { fillInterior } from './process';

export interface AssetEntry {
  /** Référence stockée dans la carte. */
  key: string;
  name: string;
  category: string;
  source: 'builtin' | 'folder';
  url: string;
}

export type FolderState = 'none' | 'needs-permission' | 'ready';

const IMAGE_RE = /\.(png|webp|jpe?g|svg)$/i;
const SVG_SIZE = 512;
const FILL_KEY = 'asset-fill-interior';

/**
 * Application de bureau (Tauri) : les tampons ne sont pas intégrés à l'exe. Ils sont lus dans le dossier « assets »
 * placé à côté de l'exe, sous les mêmes références que dans le projet (builtin/tampons/…), pour que les cartes
 * s'ouvrent pareil. Seul l'habillage (rose des vents) reste intégré.
 */
const APP_PACK = 'tampons';

/** Vrai dans l'application de bureau. */
export const isDesktopApp = () => '__TAURI_INTERNALS__' in window;

const baseName = (path: string) => path.split('/').pop()!.replace(IMAGE_RE, '');

/**
 * Anciens noms de dossiers d'assets → nom actuel : les cartes enregistrées avant un renommage
 * gardent leurs références et s'ouvrent toujours.
 */
const RENAMED_PACKS: Record<string, string> = {
  'kenney-cartography': 'tampons',
};

/** Référence d'asset mise à jour si elle pointe vers un dossier renommé. */
export function currentAssetKey(key: string): string {
  const m = /^builtin\/([^/]+)\/(.*)$/.exec(key);
  const renamed = m && RENAMED_PACKS[m[1]];
  return renamed ? `builtin/${renamed}/${m[2]}` : key;
}

type Listener = () => void;

export class AssetLibrary {
  builtin: AssetEntry[] = [];
  folder: AssetEntry[] = [];
  folderName: string | null = null;
  folderState: FolderState = 'none';
  fillInterior = localStorage.getItem(FILL_KEY) !== '0';

  private byKey = new Map<string, AssetEntry>();
  private textures = new Map<string, Texture | null>();
  private loading = new Map<string, Promise<Texture | null>>();
  private folderHandle: FileSystemDirectoryHandle | null = null;
  private listeners = new Set<Listener>();
  private textureListeners = new Set<Listener>();
  private textureNotifyQueued = false;

  constructor() {
    for (const [path, url] of Object.entries(BUILTIN)) {
      const parts = path.replace(/^\/assets\//, '').split('/');
      // parts = [pack, catégorie, …, fichier]
      const category = parts.length > 2 ? parts[1] : parts[0];
      this.builtin.push({ key: `builtin/${parts.join('/')}`, name: baseName(path), category, source: 'builtin', url });
    }
    this.builtin.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    this.reindex();
    if (isDesktopApp()) void this.loadAppFolder();
  }

  /** Application de bureau : ajoute les images du dossier « assets » voisin de l'exe. */
  private async loadAppFolder(): Promise<void> {
    try {
      const { invoke, convertFileSrc } = await import('@tauri-apps/api/core');
      const found = await invoke<{ root: string; files: string[] } | null>('scan_assets');
      if (!found) return;
      const known = new Set(this.builtin.map((e) => e.key));
      for (const rel of found.files) {
        // Deux organisations acceptées : assets/<catégorie>/… (zip des tampons) ou assets/tampons/<catégorie>/…
        // (copie du dossier assets du projet). Les textures de fond du projet ne sont pas des tampons.
        if (/^textures\//i.test(rel)) continue;
        const inPack = rel.startsWith(`${APP_PACK}/`) ? rel.slice(APP_PACK.length + 1) : rel;
        const key = `builtin/${APP_PACK}/${inPack}`;
        if (known.has(key)) continue;
        known.add(key);
        const parts = inPack.split('/');
        this.builtin.push({
          key, name: baseName(inPack), category: parts.length > 1 ? parts[0] : 'Divers', source: 'builtin',
          url: convertFileSrc(`${found.root}\\${rel.replace(/\//g, '\\')}`),
        });
      }
      this.builtin.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
      this.reindex();
      this.queueTextureNotify();
      this.emit();
    } catch (err) {
      console.warn('Dossier « assets » de l\'application illisible', err);
    }
  }

  get entries(): AssetEntry[] {
    return [...this.builtin, ...this.folder];
  }

  get(key: string): AssetEntry | undefined {
    return this.byKey.get(key) ?? this.byKey.get(currentAssetKey(key));
  }

  /** Appelé quand la liste des assets ou l'état du dossier change. */
  onChange(fn: Listener): void { this.listeners.add(fn); }
  /** Appelé quand de nouvelles textures sont prêtes. */
  onTextures(fn: Listener): void { this.textureListeners.add(fn); }

  // ---------- Textures ----------

  /** Texture prête, ou null (le chargement est alors lancé en arrière-plan). */
  texture(key: string): Texture | null {
    const t = this.textures.get(key);
    if (t !== undefined) return t;
    void this.load(key);
    return null;
  }

  load(key: string): Promise<Texture | null> {
    if (this.textures.has(key)) return Promise.resolve(this.textures.get(key)!);
    let p = this.loading.get(key);
    if (!p) {
      const entry = this.get(key);
      // Asset inconnu (ex. dossier pas encore reconnecté) : on réessaiera quand la liste changera.
      if (!entry) return Promise.resolve(null);
      p = this.createTexture(entry, this.fillInterior).then((tex) => {
        if (this.loading.get(key) !== p) return tex; // réglage changé entre-temps
        this.loading.delete(key);
        this.textures.set(key, tex);
        this.queueTextureNotify();
        return tex;
      });
      this.loading.set(key, p);
    }
    return p;
  }

  setFillInterior(on: boolean): void {
    if (on === this.fillInterior) return;
    this.fillInterior = on;
    localStorage.setItem(FILL_KEY, on ? '1' : '0');
    // Les anciennes textures restent affichées jusqu'à ce que les nouvelles soient prêtes.
    this.textures.clear();
    this.loading.clear();
    this.queueTextureNotify();
    this.emit();
  }

  private async createTexture(entry: AssetEntry, fill: boolean): Promise<Texture | null> {
    try {
      const img = new Image();
      // Images servies par l'application de bureau (asset://) : autre origine, il faut CORS pour lire leurs pixels.
      img.crossOrigin = 'anonymous';
      img.src = entry.url;
      await img.decode();
      let w = img.naturalWidth || SVG_SIZE;
      let h = img.naturalHeight || SVG_SIZE;
      if (/\.svg$/i.test(entry.key)) {
        const k = SVG_SIZE / Math.max(w, h);
        w = Math.round(w * k);
        h = Math.round(h * k);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
      if (fill) fillInterior(canvas);
      return new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true }) });
    } catch (err) {
      console.warn(`Impossible de charger l'asset ${entry.key}`, err);
      return null;
    }
  }

  private queueTextureNotify(): void {
    if (this.textureNotifyQueued) return;
    this.textureNotifyQueued = true;
    requestAnimationFrame(() => {
      this.textureNotifyQueued = false;
      for (const fn of this.textureListeners) fn();
    });
  }

  // ---------- Dossier personnel ----------

  get canPickFolder(): boolean {
    return typeof window.showDirectoryPicker === 'function';
  }

  /** Au démarrage : retrouve le dossier choisi la dernière fois. */
  async restoreFolder(): Promise<void> {
    const handle = await loadFolderHandle();
    if (!handle) return;
    this.folderHandle = handle;
    this.folderName = handle.name;
    if ((await handle.queryPermission({ mode: 'read' })) === 'granted') {
      await this.scanHandle(handle);
    } else {
      this.folderState = 'needs-permission';
      this.emit();
    }
  }

  /** Redemande l'accès au dossier mémorisé (doit suivre un clic). */
  async reconnectFolder(): Promise<void> {
    const handle = this.folderHandle;
    if (!handle) return;
    if ((await handle.requestPermission({ mode: 'read' })) === 'granted') await this.scanHandle(handle);
  }

  async pickFolder(): Promise<void> {
    if (!window.showDirectoryPicker) return;
    let handle: FileSystemDirectoryHandle;
    try {
      handle = await window.showDirectoryPicker({ id: 'assets', mode: 'read' });
    } catch {
      return; // annulé
    }
    this.folderHandle = handle;
    await saveFolderHandle(handle);
    await this.scanHandle(handle);
  }

  /** Repli pour les navigateurs sans showDirectoryPicker (dossier non mémorisé). */
  loadFileList(files: FileList): void {
    const list = [...files].filter((f) => IMAGE_RE.test(f.name));
    if (!list.length) return;
    const root = (list[0].webkitRelativePath || list[0].name).split('/')[0];
    this.setFolderEntries(root, list.map((f) => ({ path: f.webkitRelativePath.split('/').slice(1).join('/') || f.name, file: f })));
  }

  async forgetFolder(): Promise<void> {
    await clearFolderHandle();
    this.folderHandle = null;
    this.setFolderEntries(null, []);
    this.folderState = 'none';
    this.emit();
  }

  private async scanHandle(root: FileSystemDirectoryHandle): Promise<void> {
    const found: { path: string; file: File }[] = [];
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string, depth: number) => {
      for await (const entry of dir.values()) {
        if (entry.kind === 'directory') {
          if (depth < 6) await walk(entry as FileSystemDirectoryHandle, `${prefix}${entry.name}/`, depth + 1);
        } else if (IMAGE_RE.test(entry.name)) {
          found.push({ path: prefix + entry.name, file: await (entry as FileSystemFileHandle).getFile() });
        }
      }
    };
    await walk(root, '', 0);
    this.setFolderEntries(root.name, found);
  }

  private setFolderEntries(root: string | null, files: { path: string; file: File }[]): void {
    for (const e of this.folder) {
      URL.revokeObjectURL(e.url);
      this.textures.delete(e.key);
      this.loading.delete(e.key);
    }
    this.folderName = root;
    this.folder = files
      .map(({ path, file }) => {
        const parts = path.split('/');
        return {
          key: `folder/${root}/${path}`,
          name: baseName(path),
          category: parts.length > 1 ? parts[0] : root ?? 'Mon dossier',
          source: 'folder' as const,
          url: URL.createObjectURL(file),
        };
      })
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    this.folderState = root ? 'ready' : 'none';
    this.reindex();
    this.queueTextureNotify();
    this.emit();
  }

  private reindex(): void {
    this.byKey = new Map(this.entries.map((e) => [e.key, e]));
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
