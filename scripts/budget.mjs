// Size budget CI: initial load per page (HTML+CSS+JS, brotli) must stay
// under catalog budgets. Lazy chunks are reported, not counted.
import { readFileSync, statSync, existsSync } from "node:fs";
import { brotliCompressSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");
const catalog = JSON.parse(readFileSync(resolve(root, "packages/catalog/catalog.json"), "utf8"));
const brotli = (p) => brotliCompressSync(readFileSync(p)).length;
function pageBudget(htmlRel, budgetKB, label) {
  const htmlPath = resolve(dist, htmlRel);
  if (!existsSync(htmlPath)) { console.error(`missing ${htmlRel}`); return false; }
  const html = readFileSync(htmlPath, "utf8");
  let total = brotli(htmlPath);
  const refs = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);
  for (const ref of new Set(refs)) {
    const p = resolve(dist, "." + ref);
    if (existsSync(p)) total += brotli(p);
  }
  const kb = total / 1024;
  const ok = kb <= budgetKB;
  console.log(`${ok ? "OK " : "FAIL"} ${label}: ${kb.toFixed(1)} KiB brotli (budget ${budgetKB} KiB)`);
  return ok;
}
let ok = true;
ok = pageBudget("index.html", 30, "home") && ok;
ok = pageBudget("media/index.html", 80, "media") && ok;
for (const app of catalog.apps.filter((a) => a.status === "available")) {
  ok = pageBudget(`${app.id}/index.html`, app.shellBudgetKB, app.id) && ok;
}
// single file limit (Cloudflare Pages 25MiB)
import { readdirSync } from "node:fs";
const walk = (dir) => {
  for (const n of readdirSync(dir)) {
    const p = resolve(dir, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (statSync(p).size >= 25 * 1024 * 1024) { console.error(`FAIL file over 25MiB: ${p}`); ok = false; }
  }
};
walk(dist);
process.exit(ok ? 0 : 1);
