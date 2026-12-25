// SPDX-License-Identifier: GPL-3.0-or-later
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  {
    ignores: [
      "dist/",
      "coverage/",
      "node_modules/",
      ".venv/",
      "playwright-report/",
      "test-results/",
    ],
  },
  js.configs.recommended,
  tseslint.configs.strict,
  {
    files: ["src/**/*.ts", "tests/**/*.ts"],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // Conflicts with no-non-null-assertion from the strict set: it rewrites "x as T" into "x!".
      "@typescript-eslint/non-nullable-type-assertion-style": "off",
      // Numbers print the same in a template as with String(); other types still need a conversion.
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      // An arrow shorthand such as (x) => list.push(x) is a common callback form; blocks elsewhere stay checked.
      "@typescript-eslint/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true }],
    },
  },
  {
    files: ["tests/e2e/**/*.spec.ts"],
    rules: {
      // REQ-080: the test of helpers/test.ts fails for every error that the game caught.
      "no-restricted-imports": [
        "error",
        { name: "@playwright/test", message: "Import from tests/e2e/helpers/test.ts." },
      ],
    },
  },
);
