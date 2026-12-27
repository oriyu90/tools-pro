import { defineConfig } from "vite";
import { resolve } from "node:path";
import catalog from "./packages/catalog/catalog.json" with { type: "json" };

// catalog is the single source of truth: available apps become MPA entries.
const input: Record<string, string> = {
  main: resolve(__dirname, "apps/index.html"),
  media: resolve(__dirname, "apps/media/index.html"),
  offline: resolve(__dirname, "apps/offline/index.html"),
  licenses: resolve(__dirname, "apps/licenses/index.html"),
  about: resolve(__dirname, "apps/about/index.html"),
};
for (const app of catalog.apps) {
  if (app.status === "available") input[app.id] = resolve(__dirname, `apps/${app.id}/index.html`);
}
export default defineConfig({
  root: "apps",
  publicDir: "public",
  resolve: {
    alias: {
      "@tp/catalog": resolve(__dirname, "packages/catalog/src/index.ts"),
      "@tp/core": resolve(__dirname, "packages/core/src/index.ts"),
      "@tp/ui": resolve(__dirname, "packages/ui/src/index.ts"),
      "@tp/worker-kit": resolve(__dirname, "packages/worker-kit/src/index.ts"),
      "@tp/i18n": resolve(__dirname, "packages/i18n/src/index.ts"),
    },
  },
  worker: { format: "es" },
  build: {
    outDir: "../dist", emptyOutDir: true, target: "es2022",
    cssCodeSplit: true, sourcemap: false, chunkSizeWarningLimit: 1200,
    rollupOptions: { input },
  },
});
