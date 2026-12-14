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
        // Rough preview (plan v0.1.x): unit tests for the loaders follow in M2, then these lines go.
        "src/terrain.ts",
        "src/world.ts",
        // Type declarations only, no executable lines.
        "src/env.d.ts",
      ],
      reporter: ["text", "json-summary"],
      thresholds: { lines: 99 },
    },
  },
});
