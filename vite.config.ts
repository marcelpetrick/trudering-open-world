// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const version = readFileSync(new URL("./VERSION", import.meta.url), "utf8").trim();

export default defineConfig({
  // Relative asset paths, so the build works under /trudering-open-world/ on GitHub Pages.
  base: "./",
  // World data from the pipeline (D-005) is served at ./world/...
  publicDir: "web/public",
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  build: {
    // three.js makes the bundle about 650 kB minified (163 kB gzip); one chunk is fine for now.
    chunkSizeWarningLimit: 1000,
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
  },
});
