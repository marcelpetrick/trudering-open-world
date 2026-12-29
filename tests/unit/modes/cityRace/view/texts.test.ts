// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the texts of the city race have the same keys and the same values in the four languages.
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../../../../../src/text/language";
import { words, type Language } from "../../../../../src/text/words";
import { en } from "../../../../../src/text/en";
import { cityTexts, TEXTS } from "../../../../../src/modes/cityRace/view/texts";

afterEach(() => setLanguage());

const LANGUAGES = ["en", "de", "hr", "zh"] as const satisfies readonly Language[];

/** Every text with its key; a text with values gets numbers and words that nobody writes. */
function said(part: unknown, path = ""): [key: string, text: string][] {
  if (typeof part === "string") return [[path, part]];
  if (typeof part === "function")
    return [
      [
        path,
        (part as (values: object) => string)({ next: 3, all: 5, name: "@", keys: 4, key: "Esc" }),
      ],
    ];
  return Object.entries(part as object).flatMap(([key, value]) => said(value, `${path}.${key}`));
}

describe.each(LANGUAGES)("the texts in %s", (language) => {
  it("have the keys of English, and none is empty or has a sign of a mistake", () => {
    const own = said(TEXTS[language]);
    expect(own.map(([key]) => key)).toEqual(said(TEXTS.en).map(([key]) => key));
    for (const [key, text] of own) {
      expect(text.trim(), key).not.toBe("");
      expect(text, key).toBe(text.normalize("NFC"));
      expect(text, key).not.toMatch(/undefined|NaN| {2}/);
    }
  });

  it("say every value that they are given", () => {
    const { hud, start, results } = TEXTS[language];
    expect(hud.checkpoint({ next: 3, all: 5 })).toMatch(/3.*5/);
    expect(hud.resume({ key: "Esc" })).toContain("Esc");
    expect(start.together({ keys: 4 })).toContain("4");
    expect(results.wins({ name: "@" })).toContain("@");
    expect(results.nameOf({ name: "@" })).toContain("@");
  });

  it("are those of the language of now", () => {
    setLanguage({ language, start: en, numbers: words(language) });
    expect(cityTexts()).toBe(TEXTS[language]);
  });
});
