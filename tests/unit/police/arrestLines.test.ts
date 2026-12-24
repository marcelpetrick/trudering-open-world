// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  ARREST_LINES,
  DIZZY_LINE,
  FIGURE_LINES,
  GOODBYE_LINE,
  OFFICER_LINES,
} from "../../../src/police/arrestLines";

describe("the lines of the arrest scene (REQ-061)", () => {
  it("are short, in NFC Unicode and all different", () => {
    const graphemes = new Intl.Segmenter("de", { granularity: "grapheme" });
    for (const line of ARREST_LINES) {
      expect(line).toBe(line.normalize("NFC"));
      expect([...graphemes.segment(line)].length, line).toBeLessThanOrEqual(16);
    }
    expect(new Set(ARREST_LINES).size).toBe(ARREST_LINES.length);
    expect(ARREST_LINES).toEqual([...OFFICER_LINES, ...FIGURE_LINES, GOODBYE_LINE, DIZZY_LINE]);
  });
});
