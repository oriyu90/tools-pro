// Generates dist/sw.js with a precache list scanned from dist itself,
// so hashed assets can never be missed (offline revisit safety).
import { readdirSync, statSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = resolve(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push("/" + relative(dist, p).replaceAll("\\", "/"));
  }
};
walk(dist);
// Precache shell only: HTML, CSS, entry JS, icons, manifest.
// Lazy encoder chunks (mediabunny etc.) are runtime-cached on first use.
const isLazy = (f) => /mediabunny|encoder|aac|flac|mp3/i.test(f) ||
  (() => { try { return statSync(resolve(dist, "." + f)).size > 150 * 1024; } catch { return false; } })();
const precache = files.filter((f) =>
  !isLazy(f) && f !== "/sw.js" && !f.endsWith(".map") &&
  /\.(html|css|js|png|svg|webmanifest|json)$/.test(f));
if (!precache.includes("/index.html")) precache.push("/index.html");
const buildId = createHash("sha256").update(precache.join("\n") +
  precache.map((f) => { try { return statSync(resolve(dist, "." + f)).size; } catch { return 0; } }).join(","))
  .digest("hex").slice(0, 12);
const total = precache.reduce((s, f) => { try { return s + statSync(resolve(dist, "." + f)).size; } catch { return s; } }, 0);
console.log(`postbuild: precache ${precache.length} files, ${(total / 1024).toFixed(0)} KiB raw, build ${buildId}`);
if (total > 40 * 1024 * 1024) { console.error("precache over 40MiB hard limit"); process.exit(1); }

const sw = `// tools-pro service worker (generated, build ${buildId})
const BUILD_ID = ${JSON.stringify(buildId)};
const PRECACHE = ${JSON.stringify(precache)};
const PRE = "tools-pro-precache-" + BUILD_ID;
const RUNTIME = "tools-pro-runtime-v1";
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(PRE).then((c) => c.addAll(PRECACHE)));
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    const old = keys.filter((k) => k.startsWith("tools-pro-precache-") && k !== PRE);
    // keep one previous generation for other tabs' lazy chunks
    for (const k of old.slice(0, -1)) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("message", (e) => { if (e.data?.type === "SKIP_WAITING") self.skipWaiting(); });
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.headers.has("range")) return;
  e.respondWith((async () => {
    const cache = await caches.open(PRE);
    const hit = await cache.match(req, { ignoreSearch: true }) ||
      await cache.match(url.pathname === "/" ? "/index.html" : url.pathname + "index.html");
    if (hit && (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/"))) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && url.pathname.startsWith("/assets/")) {
        const rt = await caches.open(RUNTIME);
        rt.put(req, res.clone());
      }
      return res;
    } catch {
      if (hit) return hit;
      const rt = await caches.open(RUNTIME);
      const rtHit = await rt.match(req);
      if (rtHit) return rtHit;
      if (req.mode === "navigate") {
        const offline = await cache.match("/offline/index.html");
        if (offline) return offline;
      }
      return new Response("offline", { status: 503 });
    }
  })());
});
`;
writeFileSync(resolve(dist, "sw.js"), sw);
