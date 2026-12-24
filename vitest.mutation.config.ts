// SPDX-License-Identifier: GPL-3.0-or-later
import { configDefaults, defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config.ts";

/**
 * The unit tests for `npm run mutation`. The tests on the shipped world take minutes on the changed
 * code and would run for thousands of mutants, so they stay out (MD-007).
 */
export default mergeConfig(
  base,
  defineConfig({
    test: {
      exclude: [...configDefaults.exclude, "tests/unit/**/*.real.test.ts"],
      testTimeout: 60_000,
    },
  }),
);
