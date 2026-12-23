// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The rules of the police chase in words for the player (REQ-051). The Help overlay (ui/help.ts)
 * and the README show these rows; a unit test keeps both in step with the numbers in rules.ts.
 */
import { POLICE } from "./rules";

type Rules = Readonly<
  Record<
    | "hitsToStart"
    | "hitWindow"
    | "catchRange"
    | "catchSpeed"
    | "catchTime"
    | "holdTime"
    | "escapeRange"
    | "escapeTime"
    | "chaseTime",
    number
  >
>;

export const POLICE_HEADS = ["Police chase", "Rule"] as const;

/** One sentence below the table. */
export const POLICE_NOTE = "Press O and clear Police chases to turn the chases off.";

/** What happens, and the rule for it. */
export function policeRows(rules: Rules = POLICE): readonly (readonly [string, string])[] {
  const kmh = Math.round(rules.catchSpeed * 3.6);
  const minutes = rules.chaseTime / 60;
  return [
    [
      "Chase starts",
      `${rules.hitsToStart} hits on cars, signs, lamps or traffic lights within ${rules.hitWindow} s`,
    ],
    [
      "Caught",
      `police within ${rules.catchRange} m while you move slower than ${kmh} km/h for ${rules.catchTime} s, or you get out near them`,
    ],
    ["In the airplane", "the police follow but cannot catch you; you escape as on the ground"],
    ["After a catch", `your car is held for ${rules.holdTime} s, then play goes on`],
    [
      "You escape",
      `more than ${rules.escapeRange} m away for ${rules.escapeTime} s, or after ${minutes} minutes`,
    ],
  ];
}

/** The table and the sentence for the README, without a trailing newline. */
export function policeMarkdown(): string {
  const line = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  return [line(POLICE_HEADS), "|---|---|", ...policeRows().map(line), "", POLICE_NOTE].join("\n");
}
