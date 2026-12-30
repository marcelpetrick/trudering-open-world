// SPDX-License-Identifier: GPL-3.0-or-later
// What the player reads: the parts of a line joined, as the page shows them.
import { say } from "../../../src/text/language";
import type { LineEntry } from "../../../src/ui/controls";
import { capOf } from "../../../src/ui/keyLine";
import type { ModeWords } from "../../../src/ui/modeLabel";

/** The line of keys, for example "F car · H help". */
export const lineText = (entries: readonly LineEntry[]) =>
  entries.map((entry) => [capOf(entry), say().line[entry]].filter(Boolean).join(" ")).join(" · ");

/** The line of the mode, for example "Car · 50 km/h · Repairing". */
export const modeText = ({ name, speed, note }: ModeWords) =>
  [name, speed, note].filter(Boolean).join(" · ");

/** The calls of a mock, with the words that a note says now in place of the function (REQ-084). */
export const wordsOf = ({ mock }: { readonly mock: { readonly calls: readonly unknown[][] } }) =>
  mock.calls.map((call) =>
    call.map((part) => (typeof part === "function" ? (part as () => unknown)() : part)),
  );
