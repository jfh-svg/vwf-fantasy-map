/** Mémorise le dossier d'assets choisi (IndexedDB) pour le retrouver au prochain lancement. */
const DB = 'designer-de-map';
const STORE = 'handles';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const saveFolderHandle = (h: FileSystemDirectoryHandle) => run('readwrite', (s) => s.put(h, 'assetFolder'));
export const loadFolderHandle = () => run<FileSystemDirectoryHandle | undefined>('readonly', (s) => s.get('assetFolder')).catch(() => undefined);
export const clearFolderHandle = () => run('readwrite', (s) => s.delete('assetFolder'));

/** Polices importées par l'utilisateur, conservées entre les sessions. */
export const saveFontData = (name: string, data: ArrayBuffer) => run('readwrite', (s) => s.put({ name, data }, `font:${name}`));

export async function loadFontsData(): Promise<{ name: string; data: ArrayBuffer }[]> {
  const db = await open();
  return new Promise((resolve) => {
    const out: { name: string; data: ArrayBuffer }[] = [];
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return resolve(out);
      if (String(cursor.key).startsWith('font:')) out.push(cursor.value);
      cursor.continue();
    };
    req.onerror = () => resolve(out);
  });
}
