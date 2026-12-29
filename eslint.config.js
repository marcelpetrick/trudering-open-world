// SPDX-License-Identifier: GPL-3.0-or-later
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";
import { FORBIDDEN, KEY_NAMES, NAMES_KEYS, READS_KEYS } from "./tests/unit/borders.ts";

// REQ-104: only src/input knows the keys. The files that still break a rule stand in borders.ts.
const NAMES = {
  selector: `Literal[value=${KEY_NAMES}]`,
  message: "The names of the keys stand in src/input/keys.ts.",
};
const READS = [
  "MemberExpression[object.name=/^(event|key)$/][property.name=/^(code|key)$/]",
  "ObjectPattern > Property[key.name='code'][value.type='Identifier']",
].map((selector) => ({ selector, message: "Only src/input reads the key of an event." }));
// The last block that fits a file gives the whole rule, so no file is in two of these blocks.
const keyRule = (files, ignores, rules) =>
  files.length === 0
    ? []
    : [{ files, ignores, rules: { "no-restricted-syntax": ["error", ...rules] } }];
const only = (files, others) => files.filter((file) => !others.includes(file));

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
  // REQ-104: the same table as in tests/unit/moduleBorders.test.ts.
  FORBIDDEN.map(([folder, others]) => ({
    files: [`src/${folder}/**/*.ts`],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: `^(\\.\\./)+(${others.join("|")})/`,
              message: `src/${folder} must not know ${others.join(", ")} (docs/tech.md, The interfaces).`,
            },
          ],
        },
      ],
    },
  })),
  keyRule(["src/**/*.ts"], ["src/input/**", ...NAMES_KEYS, ...READS_KEYS], [NAMES, ...READS]),
  keyRule(only(NAMES_KEYS, READS_KEYS), [], READS),
  keyRule(only(READS_KEYS, NAMES_KEYS), [], [NAMES]),
);
