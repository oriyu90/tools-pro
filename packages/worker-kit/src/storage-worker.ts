// Storage worker: OPFS writes go through createSyncAccessHandle here
// (main-thread createWritable is Safari 26+ only). Protocol v1.
type Req = { id: number; op: string; path?: string; data?: ArrayBuffer; offset?: number };
const root = async (): Promise<FileSystemDirectoryHandle> => {
  const dir = await navigator.storage.getDirectory();
  return dir.getDirectoryHandle("tools-pro", { create: true });
};
async function fileHandle(path: string, create: boolean): Promise<FileSystemFileHandle> {
  const parts = path.split("/").filter(Boolean);
  let dir = await root();
  for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create });
  return dir.getFileHandle(parts[parts.length - 1]!, { create });
}
async function withSync<T>(path: string, create: boolean, fn: (h: FileSystemSyncAccessHandle) => T): Promise<T> {
  const fh = await fileHandle(path, create);
  const sync = await (fh as unknown as { createSyncAccessHandle(): Promise<FileSystemSyncAccessHandle> }).createSyncAccessHandle();
  try { return fn(sync); } finally { sync.close(); }
}
const handlers: Record<string, (r: Req) => Promise<unknown>> = {
  async probe() {
    const path = "tmp/probe.bin";
    await withSync(path, true, (h) => { h.truncate(0); h.write(new Uint8Array([1, 2, 3])); h.flush(); });
    const ok = await withSync(path, false, (h) => h.getSize() === 3);
    await handlers.remove!({ id: 0, op: "remove", path });
    return ok;
  },
  async write(r) {
    const data = new Uint8Array(r.data!);
    await withSync(r.path!, true, (h) => { h.truncate(0); h.write(data, { at: 0 }); h.flush(); });
    return data.byteLength;
  },
  async append(r) {
    const data = new Uint8Array(r.data!);
    return withSync(r.path!, true, (h) => {
      const at = r.offset ?? h.getSize();
      h.write(data, { at }); h.flush();
      return h.getSize();
    });
  },
  async truncate(r) {
    await withSync(r.path!, true, (h) => { h.truncate(r.offset ?? 0); h.flush(); });
    return r.offset ?? 0;
  },
  async read(r) {
    const fh = await fileHandle(r.path!, false);
    const file = await fh.getFile();
    return file.arrayBuffer();
  },
  async size(r) {
    try { const fh = await fileHandle(r.path!, false); return (await fh.getFile()).size; }
    catch { return -1; }
  },
  async remove(r) {
    const parts = r.path!.split("/").filter(Boolean);
    let dir = await root();
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
    await dir.removeEntry(parts[parts.length - 1]!);
    return true;
  },
};
self.onmessage = async (e: MessageEvent<Req>) => {
  const req = e.data;
  try {
    const fn = handlers[req.op];
    if (!fn) throw new Error(`unknown op ${req.op}`);
    const result = await fn(req);
    const transfer: Transferable[] = result instanceof ArrayBuffer ? [result] : [];
    (self as unknown as Worker).postMessage({ id: req.id, ok: true, result }, transfer);
  } catch (err) {
    (self as unknown as Worker).postMessage({
      id: req.id, ok: false,
      error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    });
  }
};
