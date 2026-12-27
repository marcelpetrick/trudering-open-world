// SPDX-License-Identifier: GPL-3.0-or-later
// What the player reads: the parts of a line joined, as the page shows them.
import { say } from "../../../src/text/language";
import type { LineEntry } from "../../../src/ui/controls";
import type { ModeWords } from "../../../src/ui/modeLabel";

/** The line of keys, for example "F car · H help". */
export const lineText = (entries: readonly LineEntry[]) =>
  entries
    .map((entry) => say().line[entry])
    .map(({ key, words }) => (key ? `${key} ${words}` : words))
    .join(" · ");

/** The line of the mode, for example "Car · 50 km/h · Repairing". */
export const modeText = ({ name, speed, note }: ModeWords) =>
  [name, speed, note].filter(Boolean).join(" · ");
