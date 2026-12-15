// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { isSignVisible, layoutPlate, streetNameGraphemes } from "../../../src/signs/layout";

const glyphWidth = (text: string) => streetNameGraphemes(text).length;
const narrowWidth = (text: string) => streetNameGraphemes(text).length / 2;

describe("street-name plate layout", () => {
  it("uses the measured width with padding and a 0.5 m minimum", () => {
    expect(layoutPlate("Weg", glyphWidth)).toEqual({
      lines: ["Weg"],
      width: 0.5,
      height: 0.18,
      fontSize: 0.1,
    });
    expect(layoutPlate("Birkenweg", glyphWidth)).toEqual({
      lines: ["Birkenweg"],
      width: 0.98,
      height: 0.18,
      fontSize: 0.1,
    });
  });

  it("abbreviates Straße or Strasse before it shrinks the font", () => {
    expect(layoutPlate("Ahornstraße", glyphWidth)).toEqual({
      lines: ["Ahornstr."],
      width: 0.98,
      height: 0.18,
      fontSize: 0.1,
    });
    expect(layoutPlate("Jägerhausstraße", glyphWidth)).toEqual({
      lines: ["Jägerhausstr."],
      width: 1,
      height: 0.18,
      fontSize: 0.92 / 13,
    });
    expect(layoutPlate("Alte A. Straße", glyphWidth).lines).toEqual(["Alte A. Str."]);
    expect(layoutPlate("Hauptstrasse", glyphWidth).lines).toEqual(["Hauptstr."]);
    expect(layoutPlate("Straße der Einheit", glyphWidth).lines).toEqual(["Straße der", "Einheit"]);
  });

  it("keeps the full name when it fits at the normal font size", () => {
    expect(layoutPlate("Ahornstraße", narrowWidth)).toEqual({
      lines: ["Ahornstraße"],
      width: 0.63,
      height: 0.18,
      fontSize: 0.1,
    });
  });

  it("breaks a long name into two lines after a hyphen or at a space", () => {
    expect(layoutPlate("Friedrich-Wilhelm-Jägerhausstraße", narrowWidth)).toEqual({
      lines: ["Friedrich-Wilhelm-", "Jägerhausstr."],
      width: 0.98,
      height: 0.3,
      fontSize: 0.1,
    });
    expect(layoutPlate("München Ost (Busbahnhof Messestadt Ost)", narrowWidth)).toEqual({
      lines: ["München Ost (Busbahnhof", "Messestadt Ost)"],
      width: 1,
      height: 0.3,
      fontSize: 0.92 / 11.5,
    });
  });

  it("shrinks the font instead of cutting a name without a break point", () => {
    expect(layoutPlate("👩🏽‍🚒".repeat(40), glyphWidth)).toEqual({
      lines: ["👩🏽‍🚒".repeat(40)],
      width: 1,
      height: 0.18,
      fontSize: 0.92 / 40,
    });
    // A hyphen that carries a combining mark is one grapheme, not a break point.
    const marked = "Abcdefghijklmn-\u0308opqrstuvwxyz";
    expect(layoutPlate(marked, glyphWidth)).toEqual({
      lines: [marked.normalize("NFC")],
      width: 1,
      height: 0.18,
      fontSize: 0.92 / 27,
    });
  });

  it("normalizes names and keeps grapheme clusters whole", () => {
    expect(streetNameGraphemes("a\u0308o\u0308u\u0308ß👩🏽‍🚒東")).toEqual([
      "ä",
      "ö",
      "ü",
      "ß",
      "👩🏽‍🚒",
      "東",
    ]);
    expect(layoutPlate("a\u0308o\u0308u\u0308ß👩🏽‍🚒東", glyphWidth)).toEqual({
      lines: ["äöüß👩🏽‍🚒東"],
      width: 0.68,
      height: 0.18,
      fontSize: 0.1,
    });
  });
});

describe("street-sign culling", () => {
  it("includes the 150 m boundary in three dimensions", () => {
    const sign = { x: 1, y: 2, z: 3 };
    expect(isSignVisible(sign, sign)).toBe(true);
    expect(isSignVisible(sign, { x: 91, y: 2, z: 123 })).toBe(true);
    expect(isSignVisible(sign, { x: 91, y: 3, z: 123 })).toBe(false);
    expect(isSignVisible(sign, { x: 1, y: 153, z: 3 })).toBe(false);
  });
});
