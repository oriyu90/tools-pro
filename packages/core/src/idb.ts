// Tiny IndexedDB wrapper. DB: tools-pro v1
// stores: assets, folders, projects, settings, blobs (fallback), activity
const DB_NAME = "tools-pro";
const DB_VERSION = 1;
let dbPromise: Promise<IDBDatabase> | null = null;
export function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("assets")) {
        const s = db.createObjectStore("assets", { keyPath: "id" });
        s.createIndex("kind", "kind"); s.createIndex("scope", "scope");
        s.createIndex("updatedAt", "updatedAt");
      }
      if (!db.objectStoreNames.contains("folders")) db.createObjectStore("folders", { keyPath: "id" });
      if (!db.objectStoreNames.contains("projects")) {
        const s = db.createObjectStore("projects", { keyPath: "id" });
        s.createIndex("appId", "appId"); s.createIndex("updatedAt", "updatedAt");
      }
      if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings", { keyPath: "key" });
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs", { keyPath: "id" });
      if (!db.objectStoreNames.contains("activity")) db.createObjectStore("activity", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB blocked by another tab"));
  });
  return dbPromise;
}
function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.onerror = () => reject(t.error);
  }));
}
export const idb = {
  get<T>(store: string, key: string): Promise<T | undefined> { return tx(store, "readonly", (s) => s.get(key)) as Promise<T | undefined>; },
  put<T>(store: string, value: T): Promise<void> { return tx(store, "readwrite", (s) => s.put(value)).then(() => undefined); },
  del(store: string, key: string): Promise<void> { return tx(store, "readwrite", (s) => s.delete(key)).then(() => undefined); },
  all<T>(store: string): Promise<T[]> { return tx(store, "readonly", (s) => s.getAll()) as Promise<T[]>; },
};
export async function getSetting<T>(key: string): Promise<T | undefined> {
  const row = await idb.get<{ key: string; value: T }>("settings", key);
  return row?.value;
}
export async function setSetting(key: string, value: unknown): Promise<void> {
  await idb.put("settings", { key, value });
}
