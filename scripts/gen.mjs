// Generates _headers / _redirects / sitemap / manifest / catalog-public
// from packages/catalog/catalog.json (single source of truth).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const catalog = JSON.parse(readFileSync(resolve(root, "packages/catalog/catalog.json"), "utf8"));
const pub = resolve(root, "apps/public");
mkdirSync(pub, { recursive: true });

// Validate catalog
const ids = new Set(), paths = new Set();
for (const app of catalog.apps) {
  if (ids.has(app.id)) throw new Error(`duplicate app id ${app.id}`);
  if (paths.has(app.path)) throw new Error(`duplicate app path ${app.path}`);
  ids.add(app.id); paths.add(app.path);
  const slug = app.path.replaceAll("/", "");
  if (catalog.reservedPaths.includes(slug)) throw new Error(`reserved path ${app.path}`);
  if (!app.nameJa || !app.nameEn || !app.shellBudgetKB) throw new Error(`incomplete app ${app.id}`);
}

const csp = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "connect-src 'self' blob:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
const globalHeaders = [
  `  Content-Security-Policy: ${csp}`,
  "  X-Content-Type-Options: nosniff",
  "  Referrer-Policy: no-referrer",
  "  Cross-Origin-Opener-Policy: same-origin-allow-popups",
];
const lines = ["/*", ...globalHeaders];
for (const app of catalog.apps.filter((a) => a.status === "available")) {
  const perms = [];
  if (app.permissions.includes("microphone")) perms.push("microphone=(self)");
  if (app.permissions.includes("camera")) perms.push("camera=(self)");
  if (perms.length) {
    lines.push(`${app.path}*`, `  Permissions-Policy: ${perms.join(", ")}, geolocation=(), payment=()`);
  }
}
lines.push(
  "/assets/*", "  Cache-Control: public, max-age=31536000, immutable",
  "/icons/*", "  Cache-Control: public, max-age=604800",
  "/sw.js", "  Cache-Control: no-cache", "  Service-Worker-Allowed: /",
  "/manifest.webmanifest", "  Cache-Control: no-cache", "  Content-Type: application/manifest+json",
  "/*.html", "  Cache-Control: no-cache",
  "/", "  Cache-Control: no-cache",
);
writeFileSync(resolve(pub, "_headers"), lines.join("\n") + "\n");
writeFileSync(resolve(pub, "_redirects"), [
  "/voice /voice/ 301", "/media /media/ 301", "/about /about/ 301",
  "/licenses /licenses/ 301", "/offline /offline/ 301",
  "/doc /doc/ 301", "/camera /camera/ 301", "/convert /convert/ 301",
  "",
].join("\n"));

const urls = ["/", "/media/", "/about/", "/licenses/",
  ...catalog.apps.filter((a) => a.status === "available").map((a) => a.path)];
writeFileSync(resolve(pub, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  urls.map((u) => `  <url><loc>${catalog.site.origin}${u}</loc></url>`).join("\n") +
  `\n</urlset>\n`);
writeFileSync(resolve(pub, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${catalog.site.origin}/sitemap.xml\n`);

const manifest = {
  name: "tools-pro", short_name: "tools-pro", id: "/", start_url: "/", scope: "/",
  display: "standalone", orientation: "any", lang: "ja",
  description: catalog.site.taglineJa,
  background_color: "#050505", theme_color: "#050505",
  categories: ["utilities", "productivity"],
  icons: [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
  shortcuts: [
    { name: "ボイスレコーダー", url: "/voice/", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    { name: "メディアフォルダ", url: "/media/", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
  ],
};
writeFileSync(resolve(pub, "manifest.webmanifest"), JSON.stringify(manifest, null, 2) + "\n");
writeFileSync(resolve(pub, "catalog-public.json"), JSON.stringify({
  schemaVersion: catalog.schemaVersion, site: catalog.site,
  categories: catalog.categories,
  apps: catalog.apps.map(({ id, path, category, phase, status, nameJa, nameEn, taglineJa, taglineEn }) =>
    ({ id, path, category, phase, status, nameJa, nameEn, taglineJa, taglineEn })),
}, null, 2) + "\n");
console.log(`gen: ${catalog.apps.length} apps, ${urls.length} urls`);
