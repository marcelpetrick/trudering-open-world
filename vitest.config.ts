// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [
        // Scene glue: needs a GPU (WebGL), so the e2e test covers it (D-007).
        "src/main.ts",
        // Browser glue: fetch, document.baseURI and the image and glTF loaders need a page.
        // The e2e tests load the real slice through it; buildWorld (world.ts) is unit-tested.
        "src/loadWorld.ts",
        // Street-sign scene glue: needs a GPU (WebGL) and a canvas; the e2e test covers it after
        // wiring (temporary until then). Its maths is unit-tested in layout.ts and instances.ts.
        "src/signs/index.ts",
        // Type declarations only, no executable lines.
        "src/env.d.ts",
      ],
      reporter: ["text", "json-summary"],
      thresholds: { lines: 99 },
    },
  },
});
