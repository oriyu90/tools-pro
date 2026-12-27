// Service worker registration + update toast + install prompt capture.
export function registerServiceWorker(onUpdate: () => void): void {
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).then((reg) => {
      const check = () => { void reg.update().catch(() => undefined); };
      document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
      window.addEventListener("online", check);
      reg.addEventListener("updatefound", () => {
        const sw = reg.installing;
        if (!sw) return;
        sw.addEventListener("statechange", () => {
          if (sw.state === "installed" && navigator.serviceWorker.controller) onUpdate();
        });
      });
    }).catch(() => undefined);
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloading) return; reloading = true; location.reload();
    });
  });
}
export async function applyUpdate(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  reg?.waiting?.postMessage({ type: "SKIP_WAITING" });
}
interface InstallEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let installEvent: InstallEvent | null = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e as InstallEvent; });
export function canInstall(): boolean { return installEvent !== null; }
export async function promptInstall(): Promise<boolean> {
  if (!installEvent) return false;
  await installEvent.prompt();
  const choice = await installEvent.userChoice;
  installEvent = null;
  return choice.outcome === "accepted";
}
export function isStandalone(): boolean {
  return matchMedia("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
}
export type Theme = "auto" | "light" | "dark";

export function getTheme(): Theme {
  const saved = localStorage.getItem("tp-theme");
  return saved === "light" || saved === "dark" ? saved : "auto";
}

/** Resolved appearance after applying the system preference for "auto". */
export function resolvedTheme(t: Theme = getTheme()): "light" | "dark" {
  if (t !== "auto") return t;
  return matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function paintTheme(t: Theme): void {
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", resolvedTheme(t) === "light" ? "#fafafa" : "#050505");
}

export function applyTheme(): void {
  paintTheme(getTheme());
  // Follow OS changes while in auto; notify listeners (e.g. canvas redraws).
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
    if (getTheme() === "auto") {
      paintTheme("auto");
      dispatchEvent(new CustomEvent("tp-themechange"));
    }
  });
}

export function setTheme(t: Theme): void {
  localStorage.setItem("tp-theme", t);
  // Animate the switch, but never the initial paint.
  const root = document.documentElement;
  root.classList.add("theme-anim");
  paintTheme(t);
  dispatchEvent(new CustomEvent("tp-themechange"));
  setTimeout(() => root.classList.remove("theme-anim"), 260);
}
