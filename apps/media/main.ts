import { apps } from "@tp/catalog";
import {
  listAssets, listProjects, readBlob, trashAsset, restoreAsset, deleteAssetForever,
  duplicateAsset, updateAsset, createAsset, storageEstimate, requestPersist,
  shareOrDownload, pickFiles, kindFromMime, type Asset,
} from "@tp/core";
import {
  el, icon, esc, toast, confirmDialog, attachContextMenu, formatBytes, formatDateTime,
} from "@tp/ui";
import { initShell } from "../shared";

initShell({ current: "media" });
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let filter = "all";
let query = "";
const KIND_ICON: Record<string, string> = {
  audio: "mic", image: "photo", video: "video", document: "doc", pdf: "doc",
  spreadsheet: "sheet", presentation: "deck", drawing: "cad", model3d: "cube",
  archive: "folder", font: "doc", other: "folder",
};
const KIND_LABEL: Record<string, string> = {
  audio: "音声", image: "画像", video: "動画", document: "文書", pdf: "PDF",
  spreadsheet: "表計算", presentation: "スライド", drawing: "図面", model3d: "3D",
  archive: "アーカイブ", font: "フォント", other: "ファイル",
};
function openHref(a: Asset): string | null {
  const app = apps.find((x) => x.status === "available" && x.accepts.includes(a.kind));
  return app ? `${app.path}?asset=${encodeURIComponent(a.id)}` : null;
}
async function render(): Promise<void> {
  const includeTrash = filter === "trash";
  let list = await listAssets({ includeTrash });
  if (filter === "trash") list = list.filter((a) => a.trashedAt);
  else if (filter === "favorite") list = list.filter((a) => a.favorite);
  else if (filter !== "all") list = list.filter((a) => a.kind === filter);
  if (query) list = list.filter((a) => a.name.normalize("NFKC").toLowerCase().includes(query));
  const grid = $("asset-grid");
  grid.replaceChildren();
  $("empty-note").hidden = list.length > 0;
  for (const a of list) {
    const card = el("article", "card asset-card");
    const href = openHref(a);
    card.innerHTML = `
      <div class="top"><div class="asset-icon">${icon(KIND_ICON[a.kind] ?? "folder", 24)}</div>
      <div style="min-width:0"><div class="asset-name">${a.favorite ? "★ " : ""}${esc(a.name)}</div>
      <div class="asset-meta">${KIND_LABEL[a.kind] ?? a.kind} ・ ${formatBytes(a.size)} ・ ${formatDateTime(a.updatedAt)}${a.scope === "project" ? " ・ プロジェクト専用" : ""}</div></div></div>`;
    const actions = el("div", "asset-actions");
    const add = (label: string, fn: () => void, cls = "btn small") => {
      const b = el("button", cls, label);
      b.addEventListener("click", fn);
      actions.append(b);
      return b;
    };
    if (a.trashedAt) {
      add("復元", async () => { await restoreAsset(a.id); toast("復元しました"); await render(); }, "btn small primary");
      add("完全削除", async () => {
        const ok = await confirmDialog({
          title: "完全に削除しますか？",
          body: `「${a.name}」は元に戻せません。`,
          okLabel: "完全削除", danger: true,
        });
        if (ok) { await deleteAssetForever(a.id); toast("削除しました"); await render(); }
      }, "btn small danger");
    } else {
      if (href) {
        const link = el("a", "btn small primary", "アプリで開く");
        link.href = href;
        actions.append(link);
      }
      add("書き出し", async () => {
        const data = await readBlob(a);
        const ext = a.meta.pcm === true ? ".pcm" : "";
        await shareOrDownload(new Blob([data], { type: a.mime }), a.name + (a.name.includes(".") ? "" : ext));
      });
      add(a.favorite ? "★ 解除" : "お気に入り", async () => {
        a.favorite = !a.favorite; await updateAsset(a); await render();
      });
      add("複製", async () => { await duplicateAsset(a.id); toast("複製しました"); await render(); });
      add("ゴミ箱", async () => { await trashAsset(a.id); toast("ゴミ箱へ移動しました"); await render(); }, "btn small danger");
    }
    card.append(actions);
    const download = async () => {
      const data = await readBlob(a);
      const ext = a.meta.pcm === true ? ".pcm" : "";
      await shareOrDownload(new Blob([data], { type: a.mime }), a.name + (a.name.includes(".") ? "" : ext));
    };
    attachContextMenu(card, () => a.trashedAt ? [
      { label: "復元", run: () => void (async () => { await restoreAsset(a.id); toast("復元しました"); await render(); })() },
      { label: "完全削除", danger: true, run: () => void (async () => {
        const ok = await confirmDialog({
          title: "完全に削除しますか？", body: `「${a.name}」は元に戻せません。`,
          okLabel: "完全削除", danger: true,
        });
        if (ok) { await deleteAssetForever(a.id); toast("削除しました"); await render(); }
      })() },
    ] : [
      { label: "ダウンロード", run: () => void download() },
      ...(href ? [{ label: "アプリで開く", run: () => { location.href = href; } }] : []),
      { label: a.favorite ? "★ お気に入り解除" : "お気に入り",
        run: () => void (async () => { a.favorite = !a.favorite; await updateAsset(a); await render(); })() },
      { label: "複製", run: () => void (async () => { await duplicateAsset(a.id); toast("複製しました"); await render(); })() },
      { label: "ゴミ箱へ移動", danger: true,
        run: () => void (async () => { await trashAsset(a.id); toast("ゴミ箱へ移動しました"); await render(); })() },
    ]);
    grid.append(card);
  }
  const projects = await listProjects();
  const plist = $("project-list");
  plist.replaceChildren();
  $("project-empty").hidden = projects.length > 0;
  for (const p of projects) {
    const app = apps.find((x) => x.id === p.appId);
    const a = el("a", "card project-card");
    a.href = `${app?.path ?? "/"}?project=${encodeURIComponent(p.id)}`;
    a.innerHTML = `<div class="asset-icon">${icon(app?.icon ?? "folder", 24)}</div>
      <div style="min-width:0"><div class="asset-name">${esc(p.name)}</div>
      <div class="asset-meta">${esc(app?.nameJa ?? p.appId)} ・ ${formatDateTime(p.updatedAt)}</div></div>`;
    plist.append(a);
  }
  const est = await storageEstimate();
  $("usage-text").textContent = est.quota
    ? `${formatBytes(est.usage)} / ${formatBytes(est.quota)}`
    : formatBytes(est.usage);
  ($("usage-bar") as HTMLElement).style.width =
    est.quota ? `${Math.min(100, est.usage / est.quota * 100)}%` : "0%";
  $("persist-text").textContent = est.persisted
    ? "永続化済み：ブラウザの容量整理で消えにくい状態です。"
    : "永続化されていません。大事なものは書き出して保管してください。";
}
$("filter-seg").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button");
  if (!b?.dataset.filter) return;
  filter = b.dataset.filter;
  for (const x of $("filter-seg").querySelectorAll("button"))
    x.setAttribute("aria-pressed", String(x === b));
  void render();
});
$("search").addEventListener("input", (e) => {
  query = (e.target as HTMLInputElement).value.normalize("NFKC").toLowerCase().trim();
  void render();
});
$("import-btn").addEventListener("click", async () => {
  const files = await pickFiles("*/*", true);
  for (const file of files) {
    await createAsset(
      { name: file.name, mime: file.type || "application/octet-stream", kind: kindFromMime(file.type, file.name) },
      await file.arrayBuffer(),
    );
  }
  if (files.length) { toast(`${files.length}件を取り込みました`); await render(); }
});
$("backup-btn").addEventListener("click", async () => {
  toast("バックアップを作成中…");
  const assets = await listAssets({ includeTrash: true });
  const projects = await listProjects();
  const manifest = {
    format: "tools-pro-backup", schemaVersion: 1, exportedAt: new Date().toISOString(),
    assets: assets.map(({ blobPath: _b, ...rest }) => rest), projects,
  };
  const parts: BlobPart[] = [JSON.stringify(manifest, null, 2)];
  // Simple bundle: manifest JSON download (full ZIP backup lands with convert studio).
  await shareOrDownload(new Blob(parts, { type: "application/json" }),
    `tools-pro-backup-${new Date().toISOString().slice(0, 10)}.json`);
  toast("バックアップ一覧を書き出しました。各ファイルは「書き出し」から個別に保管できます。");
});
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", async (e) => {
  e.preventDefault();
  const files = [...(e.dataTransfer?.files ?? [])];
  for (const file of files) {
    await createAsset(
      { name: file.name, mime: file.type || "application/octet-stream", kind: kindFromMime(file.type, file.name) },
      await file.arrayBuffer(),
    );
  }
  if (files.length) { toast(`${files.length}件を取り込みました`); await render(); }
});
void (async () => { await requestPersist().catch(() => false); await render(); })();
