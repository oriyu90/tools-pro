import { apps, categories, type AppDef } from "@tp/catalog";
import {
  listProjects, recentApps, favoriteApps, toggleFavoriteApp,
  storageEstimate, probeStorage, canInstall, promptInstall, isStandalone, kindFromMime,
} from "@tp/core";
import { el, icon, esc, formatBytes, formatDateTime, toast } from "@tp/ui";
import { initShell } from "./shared";

initShell({ current: "home" });

const catalogEl = document.getElementById("catalog")!;
const searchEl = document.getElementById("search") as HTMLInputElement;
let favorites = new Set<string>();

function normalize(s: string): string {
  return s.normalize("NFKC").toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}
function matches(app: AppDef, q: string): boolean {
  if (!q) return true;
  const hay = normalize([app.nameJa, app.nameEn, app.taglineJa, app.taglineEn, ...app.aliases].join(" "));
  return q.split(/\s+/).every((w) => hay.includes(w));
}
function card(app: AppDef): HTMLElement {
  const available = app.status === "available";
  const node = el(available ? "a" : "div", `app-card${available ? "" : " soon"}`);
  if (available) (node as HTMLAnchorElement).href = app.path;
  const fav = el("button", "fav-btn");
  fav.innerHTML = icon("star", 20);
  fav.setAttribute("aria-label", `${app.nameJa}をお気に入り`);
  fav.setAttribute("aria-pressed", String(favorites.has(app.id)));
  fav.addEventListener("click", async (e) => {
    e.preventDefault(); e.stopPropagation();
    favorites = new Set(await toggleFavoriteApp(app.id));
    fav.setAttribute("aria-pressed", String(favorites.has(app.id)));
  });
  const meta = available
    ? `<span class="chip">オフライン可</span><span class="chip">起動 約${app.shellBudgetKB}KB以下</span>`
    : `<span class="chip">${app.status === "future" ? "将来" : `フェーズ${app.phase}・近日公開`}</span>`;
  node.innerHTML = `
    <div class="app-icon">${icon(app.icon, 26)}</div>
    <div class="app-name">${esc(app.nameJa)}</div>
    <div class="app-tagline">${esc(app.taglineJa)}</div>
    <div class="app-meta">${meta}</div>`;
  node.append(fav);
  return node;
}
function render(q = ""): void {
  catalogEl.replaceChildren();
  let any = false;
  for (const cat of categories) {
    const list = apps.filter((a) => a.category === cat.id && matches(a, q))
      .sort((a, b) => a.order - b.order);
    if (!list.length) continue;
    any = true;
    const h = el("h2", "section-title", cat.nameJa);
    const grid = el("div", "app-grid");
    for (const app of list) grid.append(card(app));
    catalogEl.append(h, grid);
  }
  document.getElementById("no-result")!.hidden = any;
}
searchEl.addEventListener("input", () => render(normalize(searchEl.value.trim())));
document.addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement;
  const typing = /INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable;
  if ((e.key === "/" && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
    e.preventDefault(); searchEl.focus(); searchEl.select();
  }
});

async function renderContinue(): Promise<void> {
  try {
    const projects = (await listProjects()).slice(0, 6);
    if (projects.length) {
      const section = document.getElementById("continue-section")!;
      const list = document.getElementById("continue-list")!;
      section.hidden = false;
      for (const p of projects) {
        const app = apps.find((a) => a.id === p.appId);
        const a = el("a", "continue-card");
        a.href = `${app?.path ?? "/"}?project=${encodeURIComponent(p.id)}`;
        a.innerHTML = `<div class="app-icon">${icon(app?.icon ?? "folder", 24)}</div>
          <div class="grow"><div class="name">${esc(p.name)}</div>
          <div class="muted" style="font-size:12px">${esc(app?.nameJa ?? p.appId)} ・ ${formatDateTime(p.updatedAt)}</div></div>`;
        list.append(a);
      }
    }
    const recent = await recentApps();
    const recentList = apps.filter((a) => a.status === "available" && recent[a.id])
      .sort((a, b) => (recent[b.id] ?? 0) - (recent[a.id] ?? 0));
    if (recentList.length) {
      document.getElementById("recent-section")!.hidden = false;
      const row = document.getElementById("recent-list")!;
      for (const app of recentList) {
        const a = el("a", "mini-chip");
        a.href = app.path;
        a.innerHTML = `${icon(app.icon, 18)}<span>${esc(app.nameJa)}</span>`;
        row.append(a);
      }
    }
  } catch { /* storage unavailable: launcher still works */ }
}
async function renderStorage(): Promise<void> {
  const line = document.getElementById("storage-line")!;
  const probe = await probeStorage().catch(() => ({ opfs: false, indexedDb: false }));
  if (!probe.indexedDb) {
    line.textContent = "このブラウザでは保存機能が使えません（プライベートウィンドウ等）。ファイルの書き出しで保管してください。";
    return;
  }
  const est = await storageEstimate();
  line.textContent = est.quota
    ? `tools-proストレージ使用量 約${formatBytes(est.usage)} / 上限目安 ${formatBytes(est.quota)}${est.persisted ? "（永続化済み）" : ""}`
    : "";
}
function renderNotice(): void {
  if (localStorage.getItem("tp-notice-closed")) return;
  const wrap = document.getElementById("notice")!;
  const n = el("div", "notice");
  n.innerHTML = `<div class="grow"><strong>ファイルはこの端末の中だけに保存されます。</strong>
    <div class="muted" style="font-size:13.5px">サーバーへ送信されません。ブラウザのサイトデータを消すと消えるため、大事なものは書き出して保管してください。</div></div>`;
  const close = el("button", "btn small ghost", "閉じる");
  close.addEventListener("click", () => { localStorage.setItem("tp-notice-closed", "1"); n.remove(); });
  n.append(close);
  wrap.append(n);
}
// File drop routing
let dragDepth = 0;
document.addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; document.body.classList.add("dragging"); });
document.addEventListener("dragleave", () => { if (--dragDepth <= 0) document.body.classList.remove("dragging"); });
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", async (e) => {
  e.preventDefault(); dragDepth = 0; document.body.classList.remove("dragging");
  const file = e.dataTransfer?.files[0];
  if (!file) return;
  const kind = kindFromMime(file.type, file.name);
  const target = apps.find((a) => a.status === "available" && a.accepts.includes(kind));
  if (!target) { toast(`「${file.name}」を開けるアプリはまだ公開されていません`); return; }
  // Hand the file over through the media folder, then open the app.
  const { createAsset } = await import("@tp/core");
  const asset = await createAsset(
    { name: file.name, mime: file.type || "application/octet-stream", kind },
    await file.arrayBuffer(),
  );
  location.href = `${target.path}?asset=${encodeURIComponent(asset.id)}`;
});
document.addEventListener("paste", (e) => {
  const file = e.clipboardData?.files[0];
  if (file) toast("ファイルを受け取りました。ドロップと同じように開けます");
});

const installBtn = document.getElementById("install-btn") as HTMLButtonElement;
const syncInstall = () => { installBtn.hidden = !(canInstall() && !isStandalone()); };
window.addEventListener("beforeinstallprompt", () => setTimeout(syncInstall, 0));
installBtn.addEventListener("click", async () => { await promptInstall(); syncInstall(); });

void (async () => {
  favorites = new Set(await favoriteApps().catch(() => []));
  render();
  renderNotice();
  await renderContinue();
  await renderStorage();
  syncInstall();
})();
