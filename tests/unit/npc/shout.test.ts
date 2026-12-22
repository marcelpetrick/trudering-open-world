// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-031: the short line a person shouts at the driver, chosen per person and event.
import { describe, expect, it } from "vitest";
import { SHOUT_LINES, SHOUT_SECONDS, shoutLine } from "../../../src/npc/shout";

const graphemes = (text: string) => [...new Intl.Segmenter("de").segment(text)].length;

describe("shout lines (REQ-031)", () => {
  it("are short, friendly lines, old and young, in normalised Unicode", () => {
    expect(SHOUT_LINES).toEqual(
      expect.arrayContaining(["Hey!", "Pass doch auf!", "Spinnst du?", "Langsam!", "Obacht!"]),
    );
    expect(SHOUT_LINES).toEqual(expect.arrayContaining(["Six seven!", "Digga, was?!", "Bruh!"]));
    expect(new Set(SHOUT_LINES).size).toBe(SHOUT_LINES.length);
    for (const line of SHOUT_LINES) {
      expect(line.normalize("NFC")).toBe(line);
      expect(graphemes(line)).toBeGreaterThan(0);
      expect(graphemes(line)).toBeLessThanOrEqual(16);
    }
    // One line has an umlaut: the bubble atlas draws any Unicode text.
    expect(SHOUT_LINES.some((line) => /[äöüÄÖÜß]/u.test(line))).toBe(true);
    expect(SHOUT_SECONDS).toBe(2);
  });

  it("picks the same line for the same person and event, and varies otherwise", () => {
    expect(shoutLine(7, 1)).toBe(shoutLine(7, 1));
    const lines = new Set<number>();
    for (let id = 1; id <= 60; id++) {
      for (let event = 1; event <= 3; event++) {
        const line = shoutLine(id, event);
        expect(Number.isInteger(line)).toBe(true);
        expect(line).toBeGreaterThanOrEqual(0);
        expect(line).toBeLessThan(SHOUT_LINES.length);
        lines.add(line);
      }
    }
    expect(lines.size).toBe(SHOUT_LINES.length);
    // The second shout of a person need not repeat the first.
    expect([1, 2, 3, 4].map((event) => shoutLine(5, event))).not.toEqual(
      Array(4).fill(shoutLine(5, 1)),
    );
  });

  it("gives known lines for known inputs", () => {
    expect([shoutLine(1, 1), shoutLine(2, 1), shoutLine(1, 2), shoutLine(3, 1)]).toEqual([
      19, 22, 13, 6,
    ]);
  });
});
