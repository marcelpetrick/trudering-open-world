// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { POLICE } from "../../../src/police/rules";
import { policeMarkdown, policeRows } from "../../../src/police/table";
import { enMenus } from "../../../src/text/enMenus";

const { heads: POLICE_HEADS, note: POLICE_NOTE } = enMenus.police;

describe("the police rules for the player (REQ-051, REQ-061)", () => {
  it("says when a chase starts and how it ends, with the numbers of the rules", () => {
    expect(policeRows()).toEqual([
      [
        "Chase starts",
        "4 hits on cars, signs, lamps or traffic lights within 30 s, or a speeding ticket",
      ],
      [
        "Police cars",
        "1 at once, more after 4, 25 and 50 s; 2 more for each police car you ram, at most 10",
      ],
      [
        "Caught",
        "police within 7 m while you move slower than 10 km/h for 1.5 s, or you get out near them",
      ],
      ["In a tank", "stand still and an officer runs to you and pulls you out"],
      ["In the airplane", "the police follow but cannot catch you; you escape as on the ground"],
      [
        "After a catch",
        "officers get out and beat you up as in a cartoon, for at most 15 s; with the arrest scene off you are held for 5 s",
      ],
      [
        "You escape",
        "more than 250 m away from all of them for 15 s, or 2 minutes after the start or your last hit on a police car",
      ],
    ]);
    expect(POLICE_NOTE).toBe(
      "Press O and clear Police chases to turn the chases off, or Arrest scene to be held without officers.",
    );
  });

  it("reads every number from the constants, so a changed rule changes the table", () => {
    const other = policeRows({
      ...POLICE,
      hitsToStart: 11,
      hitWindow: 12,
      cars: [{ after: 0 }, { after: 0 }, { after: 21 }, { after: 22 }],
      perIncident: 23,
      most: 24,
      sceneMost: 20,
      catchRange: 13,
      catchSpeed: 14 / 3.6,
      catchTime: 15.5,
      holdTime: 16,
      escapeRange: 17,
      escapeTime: 18,
      chaseTime: 19 * 60,
    });
    const numbers = other.map(([, rule]) => rule.match(/[\d.]+/g));
    expect(numbers).toEqual([
      ["11", "12"],
      ["2", "21", "22", "23", "24"],
      ["13", "14", "15.5"],
      null,
      null,
      ["20", "16"],
      ["17", "18", "19"],
    ]);
  });

  it("stands in the README word for word", () => {
    const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
    expect(readme).toContain(policeMarkdown());
    expect(policeMarkdown().split("\n")).toEqual([
      "| Police chase | Rule |",
      "|---|---|",
      ...policeRows().map(([when, rule]) => `| ${when} | ${rule} |`),
      "",
      POLICE_NOTE,
    ]);
    expect(POLICE_HEADS).toEqual(["Police chase", "Rule"]);
  });
});
