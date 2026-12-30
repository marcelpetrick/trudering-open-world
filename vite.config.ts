// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { defineConfig, parseSync } from "vite";
import { slimShaders } from "./src/look/slimShaders.ts";
import { buildTools, runtimeLibraries } from "./src/ui/libraries.ts";
import { LICENCE_FILE, NOTICES_FILE, noticesText } from "./src/ui/notices.ts";
import { buildReleaseTime, requireEntries } from "./src/ui/releaseCheck.ts";
import { RELEASES } from "./src/ui/releases.ts";

const version = readFileSync(new URL("./VERSION", import.meta.url), "utf8").trim();
const readText = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const readJson = (name: string) => JSON.parse(readText(name)) as never;
// The runtime libraries with version and licence for the help overlay (REQ-048).
const pkg = readJson("./package.json");
const lock = readJson("./package-lock.json");
const libraries = runtimeLibraries(pkg, lock);
// The build and test tools for its "Built with" list.
const tools = buildTools(pkg, lock);
// The release workflow sets RELEASE_TIME for What's new (REQ-055); a wrong value stops the build.
const releaseTime = buildReleaseTime(process.env["RELEASE_TIME"], RELEASES);
// So does a wrong release entry, for example one without all four languages (REQ-084).
requireEntries(RELEASES);

// The build ships the licence of the game and those of the libraries in it (REQ-009).
const three = libraries.find(({ name }) => name === "three")?.version;
const licenceTexts = {
  [LICENCE_FILE]: readText("./LICENSE"),
  [NOTICES_FILE]: noticesText([
    {
      name: "three.js",
      ...(three && { version: three }),
      url: "https://github.com/mrdoob/three.js",
      licence: readText("./node_modules/three/LICENSE"),
    },
    {
      // The part that unpacks the buildings; it comes with three.js in a version of its own.
      name: "meshoptimizer",
      url: "https://github.com/zeux/meshoptimizer",
      licence: readText("./node_modules/meshoptimizer/LICENSE.md"),
    },
    {
      // Copied into three.js: it cuts flat shapes into triangles.
      name: "earcut",
      version: "3.0.2",
      url: "https://github.com/mapbox/earcut",
      licence: readText("./src/ui/licences/earcut.txt"),
    },
    {
      // Rewritten for three.js: it finds the hull around points.
      name: "quickhull3d",
      url: "https://github.com/mauriciopoppe/quickhull3d",
      licence: readText("./src/ui/licences/quickhull3d.txt"),
    },
    {
      // Rewritten for three.js: it inverts a 4 x 4 matrix.
      name: "gl-matrix",
      url: "https://github.com/toji/gl-matrix",
      licence: readText("./src/ui/licences/gl-matrix.txt"),
    },
    {
      // Rewritten for three.js: it finds the distance of a ray and a line.
      name: "GeometricTools",
      url: "https://github.com/pmjoniak/GeometricTools",
      licence: readText("./src/ui/licences/geometrictools.txt"),
    },
    {
      // Rewritten for three.js: a smooth curve through points.
      name: "CubicPoly",
      url: "https://stackoverflow.com/a/23980479",
      licence: readText("./src/ui/licences/cubic-poly.txt"),
    },
    {
      // Changed for three.js: the random names of its objects.
      name: "generateUUID",
      url: "https://stackoverflow.com/a/21963136",
      licence: readText("./src/ui/licences/uuid.txt"),
    },
    {
      // The sky of an older three.js, src/look/vendor/skyDome.ts.
      name: "three.js-sky",
      version: "0.187.0",
      url: "https://github.com/mrdoob/three.js",
      licence: readText("./src/ui/licences/three.txt"),
    },
    {
      // Rewritten for three.js: the colour of the sky.
      name: "atmospheric-scattering",
      url: "https://github.com/SimonWallner/kocmoc-demo",
      licence: readText("./src/ui/licences/atmospheric-scattering.txt"),
    },
    {
      // Its small helpers load the parts of the game. The rest of its file is about its own tools.
      name: "Vite",
      url: "https://github.com/vitejs/vite",
      licence: readText("./node_modules/vite/LICENSE.md").split("\n# Licenses of bundled")[0] ?? "",
    },
    {
      // The bundler inside Vite: its helper names what a part of the game gives to the others.
      name: "Rolldown",
      url: "https://github.com/rolldown/rolldown",
      licence: readText("./node_modules/rolldown/LICENSE"),
    },
  ]),
};

export default defineConfig({
  plugins: [
    {
      name: "licence-texts",
      generateBundle() {
        for (const [fileName, source] of Object.entries(licenceTexts))
          this.emitFile({ type: "asset", fileName, source });
      },
    },
    {
      name: "slim-shaders",
      apply: "build",
      enforce: "post",
      transform: {
        filter: { id: /\/src\/.*\.ts$/ },
        handler: (code) => ({
          code: slimShaders(code, (js) => parseSync("shader.js", js).program),
          map: null,
        }),
      },
    },
  ],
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
