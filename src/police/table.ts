// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The rules of the police chase in words for the player (REQ-051, REQ-061). The Help overlay (ui/help.ts)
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
    | "sceneMost"
    | "escapeRange"
    | "escapeTime"
    | "chaseTime",
    number
  > & { readonly cars: readonly { readonly after: number }[] }
>;

export const POLICE_HEADS = ["Police chase", "Rule"] as const;

/** One sentence below the table. */
export const POLICE_NOTE =
  "Press O and clear Police chases to turn the chases off, or Arrest scene to be held without officers.";

/** What happens, and the rule for it. */
export function policeRows(rules: Rules = POLICE): readonly (readonly [string, string])[] {
  const kmh = Math.round(rules.catchSpeed * 3.6);
  const minutes = rules.chaseTime / 60;
  const later = rules.cars.map(({ after }) => after).filter((after) => after > 0);
  return [
    [
      "Chase starts",
      `${rules.hitsToStart} hits on cars, signs, lamps or traffic lights within ${rules.hitWindow} s`,
    ],
    [
      "Police cars",
      `${rules.cars.length - later.length} at once, more after ${later.slice(0, -1).join(", ")} and ${later.at(-1)} s`,
    ],
    [
      "Caught",
      `police within ${rules.catchRange} m while you move slower than ${kmh} km/h for ${rules.catchTime} s, or you get out near them`,
    ],
    ["In the airplane", "the police follow but cannot catch you; you escape as on the ground"],
    [
      "After a catch",
      `officers get out and beat you up as in a cartoon, for at most ${rules.sceneMost} s; with the arrest scene off you are held for ${rules.holdTime} s`,
    ],
    [
      "You escape",
      `more than ${rules.escapeRange} m away from all of them for ${rules.escapeTime} s, or after ${minutes} minutes`,
    ],
  ];
}

/** The table and the sentence for the README, without a trailing newline. */
export function policeMarkdown(): string {
  const line = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  return [line(POLICE_HEADS), "|---|---|", ...policeRows().map(line), "", POLICE_NOTE].join("\n");
}
