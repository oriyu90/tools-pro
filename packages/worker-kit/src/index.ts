// Typed RPC client for the storage worker (protocol v1).
export class StorageWorkerClient {
  private worker: Worker;
  private seq = 0;
  private pending = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();
  constructor() {
    this.worker = new Worker(new URL("./storage-worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.result as never);
      else p.reject(new Error(e.data.error ?? "storage error"));
    };
    this.worker.onerror = () => {
      for (const p of this.pending.values()) p.reject(new Error("storage worker crashed"));
      this.pending.clear();
    };
  }
  call<T>(op: string, args: Record<string, unknown> = {}, transfer: Transferable[] = []): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: never) => void, reject });
      this.worker.postMessage({ id, op, ...args }, transfer);
    });
  }
  probe(): Promise<boolean> { return this.call("probe"); }
  async write(path: string, data: ArrayBuffer): Promise<number> {
    return this.call("write", { path, data }, [data]);
  }
  async append(path: string, data: ArrayBuffer, offset?: number): Promise<number> {
    return this.call("append", { path, data, offset }, [data]);
  }
  truncate(path: string, size: number): Promise<number> { return this.call("truncate", { path, offset: size }); }
  read(path: string): Promise<ArrayBuffer> { return this.call("read", { path }); }
  size(path: string): Promise<number> { return this.call("size", { path }); }
  remove(path: string): Promise<boolean> { return this.call("remove", { path }); }
}
let shared: StorageWorkerClient | null = null;
export function storageWorker(): StorageWorkerClient {
  shared ??= new StorageWorkerClient();
  return shared;
}
