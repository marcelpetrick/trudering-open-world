// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The rules of the police chase in words for the player (REQ-051, REQ-061). The Help overlay (ui/help.ts)
 * and the README show these rows; a unit test keeps both in step with the numbers in rules.ts.
 */
import { enMenus } from "../text/enMenus";
import { sayMenu } from "../text/sayMenu";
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
    | "chaseTime"
    | "perIncident"
    | "most",
    number
  > & { readonly cars: readonly { readonly after: number }[] }
>;

/** What happens, and the rule for it. */
export function policeRows(
  rules: Rules = POLICE,
  texts = sayMenu().police,
): readonly (readonly [string, string])[] {
  const { start, cars, caught, tank, airplane, held, escape } = texts;
  const kmh = Math.round(rules.catchSpeed * 3.6);
  const later = rules.cars.map(({ after }) => after).filter((after) => after > 0);
  return [
    [start.when, start.rule({ hits: rules.hitsToStart, seconds: rules.hitWindow })],
    [
      cars.when,
      cars.rule({
        ...{ first: rules.cars.length - later.length, later },
        ...{ more: rules.perIncident, most: rules.most },
      }),
    ],
    [caught.when, caught.rule({ metres: rules.catchRange, kmh, seconds: rules.catchTime })],
    [tank.when, tank.rule],
    [airplane.when, airplane.rule],
    [held.when, held.rule({ most: rules.sceneMost, hold: rules.holdTime })],
    [
      escape.when,
      escape.rule({
        metres: rules.escapeRange,
        seconds: rules.escapeTime,
        minutes: rules.chaseTime / 60,
      }),
    ],
  ];
}

/** The table and the sentence for the README, in English and without a trailing newline. */
export function policeMarkdown(): string {
  const { heads, note } = enMenus.police;
  const line = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  return [line(heads), "|---|---|", ...policeRows(POLICE, enMenus.police).map(line), "", note].join(
    "\n",
  );
}
