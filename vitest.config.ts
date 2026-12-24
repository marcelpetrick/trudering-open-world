// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      // The game, and the pure clip timeline of the teaser tool. tools/capture_clip.ts only
      // drives a browser to record the clips by hand, so it stays outside the gate.
      include: ["src/**/*.ts", "tools/clipTimeline.ts"],
      exclude: [
        // Scene glue: needs a GPU (WebGL), so the e2e test covers it (D-007).
        "src/main.ts",
        // Browser glue: fetch, document.baseURI and the image and glTF loaders need a page.
        // The e2e tests load the real slice through it; buildWorld (world.ts) is unit-tested.
        "src/loadWorld.ts",
        // Street-sign scene glue: needs a GPU (WebGL) and a canvas; the e2e test covers it
        // (tests/e2e/signs.spec.ts). Its maths is unit-tested in layout.ts, atlas.ts, geometry.ts,
        // instances.ts and shader.ts.
        "src/signs/index.ts",
        // Street-sign wiring: adds the meshes to the scene and the HUD line to the page, so it
        // needs WebGL and a document. The e2e test covers it; its logic is in tested modules.
        "src/signs/wire.ts",
        // Browser glue: fetch and document.baseURI need a page; parseSigns (data.ts) is tested.
        "src/signs/load.ts",
        // Web Audio glue: needs a real AudioContext (oscillators, filters, the audio clock).
        // Its numbers come from the unit-tested pure modules in src/audio/; the browser test
        // tests/e2e/audio.spec.ts checks the running context, engine pitch, wind and honk.
        "src/audio/webAudio.ts",
        // Browser glue for the roads: fetch and the texture loader need a page. parseRoads,
        // createRoads and createRoadQueries are unit-tested with the pipeline's fixture.
        "src/roads/load.ts",
        // The atlas loader uses a browser image and document URL. The tree e2e tests load both
        // atlases in the game and block one to check the error path.
        "src/trees/textures.ts",
        // Touch DOM adapter: Pointer Events, layout and pointer capture need a page.
        // The pure maths is in src/touch/core.ts (unit-tested); the e2e touch tests cover this file.
        "src/touch/dom.ts",
        // Look glue: WebGL shaders and PMREM need a GPU (D-007).
        // The pure maths is in the other src/look modules (unit-tested); the e2e tests cover these files.
        "src/look/facadeMaterial.ts",
        "src/look/groundMaterial.ts",
        "src/look/sky.ts",
        // Look glue: renderer capability checks and sky setup need WebGL (D-007, D-023).
        "src/look/install.ts",
        // Look browser glue: fetch and the texture loader need a page, as src/loadWorld.ts.
        "src/look/load.ts",
      ],
      reporter: ["text", "json-summary"],
      thresholds: {
        lines: 100,
        branches: 99,
        "src/cats/**": { lines: 100, branches: 100, functions: 100, statements: 100 },
      },
    },
  },
});
