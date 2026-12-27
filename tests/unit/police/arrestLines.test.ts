// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { BUBBLE_CELL } from "../../../src/npc/bubbles";
import {
  ARREST_LINES,
  DIZZY_LINES,
  EXCUSE_LINES,
  FIGURE_LINES,
  GOODBYE_LINE,
  OFFICER_LINES,
  PULL_LINE,
} from "../../../src/police/arrestLines";

describe("the lines of the arrest scene (REQ-061)", () => {
  it("are short, in NFC Unicode and all different", () => {
    const graphemes = new Intl.Segmenter("de", { granularity: "grapheme" });
    for (const line of ARREST_LINES) {
      expect(line).toBe(line.normalize("NFC"));
      expect([...graphemes.segment(line)].length, line).toBeLessThanOrEqual(16);
    }
    expect(new Set(ARREST_LINES).size).toBe(ARREST_LINES.length);
    expect(ARREST_LINES).toEqual([
      ...OFFICER_LINES,
      PULL_LINE,
      ...EXCUSE_LINES,
      ...FIGURE_LINES,
      ...DIZZY_LINES,
      GOODBYE_LINE,
    ]);
    // The picture with all bubbles fits every graphics card.
    expect(ARREST_LINES.length * BUBBLE_CELL.height).toBeLessThanOrEqual(4096);
  });
});
