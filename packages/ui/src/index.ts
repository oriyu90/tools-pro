export { icon } from "./icons";

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, cls?: string, text?: string,
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

let toastStack: HTMLElement | null = null;
export function toast(message: string, action?: { label: string; run: () => void }): void {
  if (!toastStack) {
    toastStack = el("div", "toast-stack");
    toastStack.setAttribute("aria-live", "polite");
    document.body.append(toastStack);
  }
  const t = el("div", "toast");
  const span = el("span", undefined, message);
  t.append(span);
  if (action) {
    const b = el("button", "btn small primary", action.label);
    b.addEventListener("click", () => { action.run(); t.remove(); });
    t.append(b);
  }
  const close = el("button", "btn small ghost", "✕");
  close.setAttribute("aria-label", "閉じる");
  close.addEventListener("click", () => t.remove());
  t.append(close);
  toastStack.append(t);
  setTimeout(() => t.remove(), action ? 12000 : 5200);
}

export function confirmDialog(opts: {
  title: string; body: string; okLabel: string; cancelLabel?: string; danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const d = el("dialog", "tp-dialog");
    const body = el("div", "dialog-body");
    body.append(el("h2", undefined, opts.title));
    const p = el("p", "muted", opts.body);
    body.append(p);
    const actions = el("div", "dialog-actions");
    const cancel = el("button", "btn", opts.cancelLabel ?? "キャンセル");
    const ok = el("button", `btn ${opts.danger ? "danger" : "primary"}`, opts.okLabel);
    actions.append(cancel, ok);
    body.append(actions);
    d.append(body);
    document.body.append(d);
    const done = (v: boolean) => { d.close(); d.remove(); resolve(v); };
    cancel.addEventListener("click", () => done(false));
    ok.addEventListener("click", () => done(true));
    d.addEventListener("cancel", () => done(false));
    d.showModal();
    ok.focus();
  });
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
}
export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}
export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
