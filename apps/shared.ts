import { applyTheme, getTheme, setTheme, resolvedTheme, registerServiceWorker, applyUpdate, type Theme } from "@tp/core";
import { el, icon, toast } from "@tp/ui";

const THEME_LABEL: Record<Theme, string> = { auto: "自動", light: "ライト", dark: "ダーク" };
const THEME_NEXT: Record<Theme, Theme> = { auto: "light", light: "dark", dark: "auto" };
const THEME_ICON: Record<Theme, string> = { auto: "contrast", light: "sun", dark: "moon" };

/** Header theme toggle (auto → light → dark), present on every page. */
function mountThemeToggle(): void {
  const header = document.querySelector(".tp-header");
  if (!header || header.querySelector(".theme-btn")) return;
  const btn = el("button", "icon-btn theme-btn");
  btn.type = "button";
  const sync = () => {
    const t = getTheme();
    btn.innerHTML = icon(THEME_ICON[t], 20);
    btn.title = `テーマ: ${THEME_LABEL[t]}（${resolvedTheme(t) === "light" ? "ライト" : "ダーク"}表示中）— クリックで切替`;
    btn.setAttribute("aria-label", btn.title);
  };
  btn.addEventListener("click", () => { setTheme(THEME_NEXT[getTheme()]); sync(); syncThemeSeg(); });
  sync();
  header.append(btn);
}

/** About page segmented control, wired here so no inline script is needed (CSP). */
function syncThemeSeg(): void {
  const seg = document.getElementById("theme-seg");
  if (!seg) return;
  const cur = getTheme();
  for (const b of seg.querySelectorAll("button")) {
    b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.theme === cur));
  }
}
function mountThemeSeg(): void {
  const seg = document.getElementById("theme-seg");
  if (!seg) return;
  seg.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b) return;
    setTheme(((b as HTMLElement).dataset.theme ?? "auto") as Theme);
    syncThemeSeg();
    document.querySelector<HTMLButtonElement>(".theme-btn")?.dispatchEvent(new Event("tp-sync"));
  });
  syncThemeSeg();
}

export function initShell(opts: { current?: string; bottomNav?: boolean } = {}): void {
  applyTheme();
  mountThemeToggle();
  mountThemeSeg();
  addEventListener("tp-themechange", () => {
    const btn = document.querySelector<HTMLButtonElement>(".theme-btn");
    if (btn) {
      const t = getTheme();
      btn.innerHTML = icon(THEME_ICON[t], 20);
      btn.title = `テーマ: ${THEME_LABEL[t]}（${resolvedTheme(t) === "light" ? "ライト" : "ダーク"}表示中）— クリックで切替`;
      btn.setAttribute("aria-label", btn.title);
    }
    syncThemeSeg();
  });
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
