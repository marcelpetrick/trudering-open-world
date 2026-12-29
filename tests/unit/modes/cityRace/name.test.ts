// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104, A-414: the name in the list of the best times: up to 12 visible characters, in every script.
import { describe, expect, it } from "vitest";
import { cleanName, cutName, NAME_LENGTH } from "../../../../src/modes/cityRace/name";

const FAMILY = "👨‍👩‍👧‍👦";
const FLAG = "🇭🇷";

describe("the name", () => {
  it.each([
    ["stays as it is", "Marcel", "Marcel"],
    ["may be empty", "", ""],
    ["has no space around it", "  Ana Šarić \n", "Ana Šarić"],
    ["is empty when it has spaces only", " \u00a0\u3000\t", ""],
    ["has one space between words", "Jo \t\n  Li", "Jo Li"],
    ["has no signs that turn the line round", "\u202eab\u2066c\u0000", "abc"],
    ["has one space where such a sign was", "a \u0000 b", "a b"],
    ["puts an accent on its letter", "Zoe\u0308", "Zo\u00eb"],
    ["is not longer than 12", "abcdefghijklm", "abcdefghijkl"],
    ["has no space at the cut", "abcdefghijk mno", "abcdefghijk"],
    ["counts accents with their letters", "e\u0301x\u0301".repeat(7), "\u00e9x\u0301".repeat(6)],
    ["counts a family as one", FAMILY.repeat(13), FAMILY.repeat(12)],
    ["counts a flag as one", FLAG.repeat(13), FLAG.repeat(12)],
    ["counts Chinese signs", "慕尼黑特鲁德林的赛车手小明", "慕尼黑特鲁德林的赛车手小"],
    ["keeps the capital ẞ and Cyrillic", "ẞ Чемпион", "ẞ Чемпион"],
  ])("%s", (_name, typed, kept) => {
    expect(cleanName(typed)).toBe(kept);
    // What is clean stays the same.
    expect(cleanName(kept)).toBe(kept);
  });

  it("is only cut while the player types, so a space may come next", () => {
    expect(NAME_LENGTH).toBe(12);
    expect(cutName("Ana ")).toBe("Ana ");
    expect(cutName(`${FAMILY.repeat(12)}x`)).toBe(FAMILY.repeat(12));
  });
});
