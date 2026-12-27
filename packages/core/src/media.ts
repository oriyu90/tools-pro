import { idb } from "./idb";
import { uid, kindFromMime, type Asset, type AssetKind, type AssetScope, type Project } from "./types";
import { storageWorker } from "@tp/worker-kit";

// Media folder (tools-proストレージ): metadata in IndexedDB, bytes in OPFS
// via the storage worker. Falls back to IndexedDB blobs when OPFS is absent.
let opfsOk: boolean | null = null;
export async function probeStorage(): Promise<{ opfs: boolean; indexedDb: boolean }> {
  let indexedDb = true;
  try { await idb.all("settings"); } catch { indexedDb = false; }
  if (opfsOk === null) {
    try { opfsOk = await storageWorker().probe(); } catch { opfsOk = false; }
  }
  return { opfs: opfsOk, indexedDb };
}
export function blobPathFor(id: string): string { return `blobs/${id}.bin`; }

export async function writeBlob(id: string, data: ArrayBuffer): Promise<string> {
  const { opfs } = await probeStorage();
  if (opfs) {
    const path = blobPathFor(id);
    await storageWorker().write(path, data);
    return path;
  }
  await idb.put("blobs", { id, data });
  return `idb:${id}`;
}
export async function appendBlob(id: string, chunk: ArrayBuffer, offset?: number): Promise<{ path: string; size: number }> {
  const { opfs } = await probeStorage();
  if (opfs) {
    const path = blobPathFor(id);
    const size = await storageWorker().append(path, chunk, offset);
    return { path, size };
  }
  const row = await idb.get<{ id: string; data: ArrayBuffer }>("blobs", id);
  const prev = row ? new Uint8Array(row.data) : new Uint8Array(0);
  const at = offset ?? prev.byteLength;
  const next = new Uint8Array(Math.max(prev.byteLength, at + chunk.byteLength));
  next.set(prev); next.set(new Uint8Array(chunk), at);
  await idb.put("blobs", { id, data: next.buffer });
  return { path: `idb:${id}`, size: next.byteLength };
}
export async function readBlob(asset: Asset): Promise<ArrayBuffer> {
  if (asset.blobPath.startsWith("idb:")) {
    const row = await idb.get<{ id: string; data: ArrayBuffer }>("blobs", asset.id);
    if (!row) throw new Error("ファイルが見つかりません");
    return row.data;
  }
  return storageWorker().read(asset.blobPath);
}
export async function deleteBlob(asset: Asset): Promise<void> {
  if (asset.blobPath.startsWith("idb:")) { await idb.del("blobs", asset.id); return; }
  try { await storageWorker().remove(asset.blobPath); } catch { /* already gone */ }
}

export interface CreateAssetInput {
  name: string; kind?: AssetKind; mime: string; scope?: AssetScope;
  appId?: string; projectId?: string; meta?: Record<string, unknown>;
}
export async function createAsset(input: CreateAssetInput, data?: ArrayBuffer): Promise<Asset> {
  const id = uid();
  const now = Date.now();
  const asset: Asset = {
    id, scope: input.scope ?? "media", appId: input.appId, projectId: input.projectId,
    name: input.name, kind: input.kind ?? kindFromMime(input.mime, input.name),
    mime: input.mime, size: data?.byteLength ?? 0, blobPath: blobPathFor(id),
    favorite: false, createdAt: now, updatedAt: now, meta: input.meta ?? {},
  };
  if (data) asset.blobPath = await writeBlob(id, data);
  await idb.put("assets", asset);
  void requestPersist();
  return asset;
}
export async function updateAsset(asset: Asset): Promise<Asset> {
  asset.updatedAt = Date.now();
  await idb.put("assets", asset);
  return asset;
}
export async function listAssets(opts: { kind?: AssetKind; scope?: AssetScope; includeTrash?: boolean } = {}): Promise<Asset[]> {
  const all = await idb.all<Asset>("assets");
  return all
    .filter((a) => (opts.includeTrash ? true : !a.trashedAt))
    .filter((a) => !opts.kind || a.kind === opts.kind)
    .filter((a) => !opts.scope || a.scope === opts.scope)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function getAsset(id: string): Promise<Asset | undefined> { return idb.get<Asset>("assets", id); }
export async function trashAsset(id: string): Promise<void> {
  const a = await getAsset(id); if (!a) return;
  a.trashedAt = Date.now(); await updateAsset(a);
}
export async function restoreAsset(id: string): Promise<void> {
  const a = await getAsset(id); if (!a) return;
  delete a.trashedAt; await updateAsset(a);
}
export async function deleteAssetForever(id: string): Promise<void> {
  const a = await getAsset(id); if (!a) return;
  await deleteBlob(a);
  await idb.del("assets", id);
}
export async function duplicateAsset(id: string, scope: AssetScope = "media", projectId?: string): Promise<Asset> {
  const src = await getAsset(id);
  if (!src) throw new Error("複製元のファイルが見つかりません");
  const data = await readBlob(src);
  return createAsset({
    name: `${src.name} のコピー`, kind: src.kind, mime: src.mime, scope,
    appId: src.appId, projectId, meta: { ...src.meta, derivedFrom: src.id },
  }, data);
}

export async function saveProject(p: Project): Promise<Project> {
  p.updatedAt = Date.now();
  await idb.put("projects", p);
  return p;
}
export async function getProject(id: string): Promise<Project | undefined> { return idb.get<Project>("projects", id); }
export async function listProjects(appId?: string): Promise<Project[]> {
  const all = await idb.all<Project>("projects");
  return all.filter((p) => !appId || p.appId === appId).sort((a, b) => b.updatedAt - a.updatedAt);
}
export function newProject(appId: string, name: string, assetId?: string): Project {
  const now = Date.now();
  return { id: uid(), appId, name, assetId, data: {}, createdAt: now, updatedAt: now };
}

export async function storageEstimate(): Promise<{ usage: number; quota: number; persisted: boolean }> {
  let usage = 0, quota = 0, persisted = false;
  try {
    const est = await navigator.storage.estimate();
    usage = est.usage ?? 0; quota = est.quota ?? 0;
    persisted = await navigator.storage.persisted();
  } catch { /* unsupported */ }
  return { usage, quota, persisted };
}
let persistAsked = false;
export async function requestPersist(): Promise<boolean> {
  if (persistAsked) return navigator.storage?.persisted?.() ?? false;
  persistAsked = true;
  try { return await navigator.storage.persist(); } catch { return false; }
}

export async function recordActivity(appId: string): Promise<void> {
  const row = await idb.get<{ key: string; value: Record<string, number> }>("activity", "apps");
  const value = row?.value ?? {};
  value[appId] = Date.now();
  await idb.put("activity", { key: "apps", value });
}
export async function recentApps(): Promise<Record<string, number>> {
  const row = await idb.get<{ key: string; value: Record<string, number> }>("activity", "apps");
  return row?.value ?? {};
}
export async function toggleFavoriteApp(appId: string): Promise<string[]> {
  const row = await idb.get<{ key: string; value: string[] }>("activity", "favoriteApps");
  const list = new Set(row?.value ?? []);
  if (list.has(appId)) list.delete(appId); else list.add(appId);
  const value = [...list];
  await idb.put("activity", { key: "favoriteApps", value });
  return value;
}
export async function favoriteApps(): Promise<string[]> {
  const row = await idb.get<{ key: string; value: string[] }>("activity", "favoriteApps");
  return row?.value ?? [];
}
