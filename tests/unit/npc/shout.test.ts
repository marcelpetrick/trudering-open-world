// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-031, REQ-088: the short line a person shouts at the driver, chosen per person and event.
import { describe, expect, it } from "vitest";
import {
  POLISH_SHOUTS,
  SHOUTS,
  SHOUT_LINES,
  SHOUT_SECONDS,
  freshShout,
  shoutLine,
} from "../../../src/npc/shout";
import { isPolish } from "../../../src/npc/street/startRules";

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
        expect(line).toBeLessThan(SHOUTS.length);
        lines.add(line);
      }
    }
    expect(lines.size).toBe(SHOUTS.length);
    // The second shout of a person need not repeat the first.
    expect([1, 2, 3, 4].map((event) => shoutLine(5, event))).not.toEqual(
      Array(4).fill(shoutLine(5, 1)),
    );
  });

  it("gives known lines for known inputs", () => {
    expect([shoutLine(1, 1), shoutLine(1, 2), shoutLine(3, 1)]).toEqual([19, 13, 6]);
    // Person 2 speaks Polish.
    expect([isPolish(2), SHOUTS[shoutLine(2, 1)]]).toEqual([true, "Gdzie się pali?!"]);
  });

  it("never come twice in a row, and a person keeps their language (REQ-088)", () => {
    expect(freshShout(3, 4)).toBe(3);
    expect(freshShout(3, 3)).toBe(4);
    const [last, polish] = [SHOUT_LINES.length - 1, SHOUT_LINES.length];
    expect(freshShout(last, last)).toBe(0);
    expect([freshShout(polish, last), freshShout(polish, polish)]).toEqual([polish, polish + 1]);
    expect(freshShout(SHOUTS.length - 1, SHOUTS.length - 1)).toBe(polish);
    // Nobody has shouted yet.
    expect([freshShout(0, -1), freshShout(polish, -1)]).toEqual([0, polish]);
  });

  it("are Polish from the one speaker in six who is, and only from them (REQ-088)", () => {
    expect(SHOUTS).toEqual([...SHOUT_LINES, ...POLISH_SHOUTS]);
    const heard = new Set<string | undefined>();
    let polish = 0;
    for (let id = 1; id <= 600; id++) {
      if (isPolish(id)) polish += 1;
      for (let event = 1; event <= 3; event++) {
        const words = SHOUTS[shoutLine(id, event)];
        expect(POLISH_SHOUTS.some((line) => line === words)).toBe(isPolish(id));
        heard.add(words);
      }
    }
    expect(polish).toBeGreaterThan(70);
    expect(polish).toBeLessThan(130);
    expect(heard.size).toBe(SHOUTS.length);
  });
});
