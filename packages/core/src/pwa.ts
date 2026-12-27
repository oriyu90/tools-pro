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
export function applyTheme(): void {
  const saved = localStorage.getItem("tp-theme");
  document.documentElement.dataset.theme = saved === "light" || saved === "dark" ? saved : "auto";
}
export function setTheme(t: "auto" | "light" | "dark"): void {
  localStorage.setItem("tp-theme", t);
  document.documentElement.dataset.theme = t;
}
