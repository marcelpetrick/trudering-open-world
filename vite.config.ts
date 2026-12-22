// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import { buildTools, runtimeLibraries } from "./src/ui/libraries.ts";
import { buildReleaseTime } from "./src/ui/releaseCheck.ts";
import { RELEASES } from "./src/ui/releases.ts";

const version = readFileSync(new URL("./VERSION", import.meta.url), "utf8").trim();
const readJson = (name: string) =>
  JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8")) as never;
// The runtime libraries with version and licence for the help overlay (REQ-048).
const pkg = readJson("./package.json");
const lock = readJson("./package-lock.json");
const libraries = runtimeLibraries(pkg, lock);
// The build and test tools for its "Built with" list.
const tools = buildTools(pkg, lock);
// The release workflow sets RELEASE_TIME for What's new (REQ-055); a wrong value stops the build.
const releaseTime = buildReleaseTime(process.env["RELEASE_TIME"], RELEASES);

export default defineConfig({
  // Relative asset paths, so the build works under /trudering-open-world/ on GitHub Pages.
  base: "./",
  // World data from the pipeline (D-005) is served at ./world/...
  publicDir: "web/public",
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __LIBRARIES__: JSON.stringify(libraries),
    __TOOLS__: JSON.stringify(tools),
    __RELEASE_TIME__: JSON.stringify(releaseTime),
  },
  build: {
    // three.js gets its own chunk, so a game update does not make browsers load it again. That
    // chunk is the library alone (about 750 kB minified) and cannot be split further; the limit
    // sits just above it, so growth of our own chunk (about 315 kB) still warns.
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "three", test: /node_modules[\\/]three[\\/]/ }],
        },
      },
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
  },
});
