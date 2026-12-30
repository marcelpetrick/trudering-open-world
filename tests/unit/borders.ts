// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: which folder of src/ must not know which other one, and who still breaks a new rule. ESLint
 * (eslint.config.js) and moduleBorders.test.ts read it, so the editor and the tests say the same.
 *
 * A list of exceptions only gets shorter. The task that cleans a file takes its name out.
 */

/** What a folder must not import, also not a type (docs/split-screen-design.md, section 3.3). */
export const FORBIDDEN: readonly (readonly [folder: string, others: readonly string[]])[] = [
  ["input", ["players", "views", "modes", "car", "cars"]],
  ["players", ["views", "modes", "look"]],
  ...["city", "npc", "police", "street"].map((folder) => [folder, ["views", "modes"]] as const),
  ...["views", "look"].map((folder) => [folder, ["input", "modes"]] as const),
];

/** A name of a key: it stands in src/input/keys.ts only. */
export const KEY_NAMES =
  /^(Key[A-Z]|Digit\d|Numpad\w+|Arrow(Up|Down|Left|Right)|(Shift|Control|Alt|Meta)(Left|Right)|Space|Enter|Escape|Tab|Backspace)$/;

/** Files outside src/input that still have a name of a key. */
export const NAMES_KEYS = [
  // The tests name the keys that they hold down: a type.
  "src/env.d.ts",
  "src/main.ts",
  // The words that stand on some keys, in each language (REQ-106). These stay.
  "src/text/de.ts",
  "src/text/en.ts",
  "src/text/hr.ts",
  "src/text/zh.ts",
  // A text field: it reads what is written, not a key of the game. This one stays.
  "src/ui/quizWindow.ts",
];

/** Files outside src/input that still read the key of an event. */
export const READS_KEYS = [
  "src/audio/settings.ts",
  "src/game/input.ts",
  "src/main.ts",
  // It makes key events for the scenes of the tests. This one stays.
  "src/perf/hooks.ts",
  "src/touch/core.ts",
  "src/touch/dom.ts",
  "src/ui/bigMap.ts",
  "src/ui/keyHint.ts",
  // It waits for the key that the player chooses. This one stays.
  "src/ui/keysDialog.ts",
  "src/ui/minimap.ts",
  "src/ui/overlayKeys.ts",
  // A text field. This one stays.
  "src/ui/quizWindow.ts",
];
