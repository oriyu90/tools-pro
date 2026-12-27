import { applyTheme, registerServiceWorker, applyUpdate } from "@tp/core";
import { el, icon, toast } from "@tp/ui";

export function initShell(opts: { current?: string; bottomNav?: boolean } = {}): void {
  applyTheme();
  registerServiceWorker(() => {
    toast("新しいバージョンがあります", { label: "更新する", run: () => void applyUpdate() });
  });
  if (opts.bottomNav !== false) {
    document.body.classList.add("has-bottom-nav");
    const nav = el("nav", "bottom-nav");
    nav.setAttribute("aria-label", "メインナビゲーション");
    const items: [string, string, string][] = [
      ["home", "/", "ホーム"], ["media", "/media/", "メディア"],
      ["voice", "/voice/", "録音"], ["about", "/about/", "情報"],
    ];
    for (const [id, href, label] of items) {
      const a = el("a");
      a.href = href;
      if (opts.current === id) a.setAttribute("aria-current", "page");
      a.innerHTML = `${icon(id === "voice" ? "mic" : id === "media" ? "folder" : id === "about" ? "settings" : "home", 22)}<span>${label}</span>`;
      nav.append(a);
    }
    document.body.append(nav);
  }
}
export function headerHtml(subtitle: string): string {
  return `<a class="tp-logo" href="/">tools-pro<small>${subtitle}</small></a>`;
}
