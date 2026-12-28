// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: the subtitle of each spoken line in the four languages.
import { describe, expect, it } from "vitest";
import { LINES } from "../../../src/inside/lines";
import { SHOUT_LINES } from "../../../src/npc/shout";
import { POLISH_SHOUTS, STREET_LINES } from "../../../src/npc/street/lines";
import { ARREST_LINES } from "../../../src/police/arrestLines";
import { spoken as de } from "../../../src/text/spoken/de";
import { spoken as en, type Spoken, type SpokenLine } from "../../../src/text/spoken/en";
import { spoken as hr } from "../../../src/text/spoken/hr";
import { spoken as zh } from "../../../src/text/spoken/zh";

const { W, ...pools } = STREET_LINES;
const street = [...Object.values(pools), ...Object.values(W)].flat().map((line) => line.de);
const house = Object.values(LINES).flat();
const lines: ReadonlySet<string> = new Set([
  ...[...SHOUT_LINES, ...ARREST_LINES, ...house],
  ...[...street, ...POLISH_SHOUTS],
]);
const LANGUAGES: Readonly<Record<string, Spoken>> = { en, de, hr, zh };
const values = (table: Spoken): string[] => Object.values(table);
/** The lines that the language gives in the same words. */
const same = (table: Spoken, from: Iterable<string> = lines) =>
  [...from].filter((line) => table[line as SpokenLine] === line);

describe("REQ-084 the subtitles of the spoken lines", () => {
  it("says each spoken line, the old ones too, and no other one, in each language", () => {
    // 24 shouts, 41 lines of the arrest, 48 in the houses, 87 and 6 in the street.
    expect(lines.size).toBe(206);
    for (const [language, table] of Object.entries(LANGUAGES)) {
      expect(new Set(Object.keys(table)), language).toEqual(lines);
      for (const text of values(table)) {
        expect(text).toBe(text.normalize("NFC").trim());
        expect(text).not.toBe("");
      }
    }
  });

  it("makes a missing line a type error", () => {
    const { "Hey!": hey, ...others } = en;
    // @ts-expect-error REQ-084: "Hey!" is missing.
    const table: Spoken = others;
    expect(table["Hey!"]).toBeUndefined();
    expect(hey).toBe("Hey!");
  });

  it("keeps the line of the cigarette in dialect in German, and says it in the other languages", () => {
    const line = "erstmal eene rochn";
    expect([en, de, hr, zh].map((table) => table[line])).toEqual([
      "First things first: a smoke.",
      line,
      "Prvo jedna cigareta.",
      "先抽根烟再说。",
    ]);
  });

  it("gives the meaning in German without dialect", () => {
    expect(de["Des zahlst du!"]).toBe("Das zahlst du!");
    expect(de["Die Hecke hat dir doch nix getan!"]).toBe("Die Hecke hat dir doch nichts getan!");
    // What is already standard German stays word for word, so it shows no subtitle.
    expect(de["Pass doch auf!"]).toBe("Pass doch auf!");
    const dialect =
      /(?<!\p{L})(a|an|des|i|is|ka|koa|mei|muaß|ned|no|nix|san|samma|scho|zam|digga)(?!\p{L})/iu;
    expect(dialect.test("Des is ka Autoscooter!")).toBe(true);
    expect(values(de).filter((text) => dialect.test(text))).toEqual([]);
  });

  it("gives the meaning in Croatian: whom, when, and in its own words (CR-06)", () => {
    expect(hr["Hab i di abonniert?"]).toBe("Imam li pretplatu na tebe?");
    expect(hr["Der Baum war älter als du!"]).toBe("To je stablo bilo starije od tebe!");
    // "Tehnički" at the start is "technically".
    expect(hr["Der TÜV war scho da …"]).toBe("Inspektor je već bio tu …");
    // A curse about bad luck, not about disorder.
    expect(hr["So ein Mist!"]).toBe("Kakav peh!");
    expect(hr["Blinken wär auch ganz nett gewesen."]).toBe("I žmigavac bi dobro došao.");
    // The garage is "servis", as on the map.
    expect(hr["Die Werkstatt lädt mich bald zum Grillen ein."]).toBe(
      "Servis će me uskoro pozvati na roštilj.",
    );
    for (const text of values(hr)) expect(text).not.toMatch(/[“"«»]/u);
  });

  it("leaves only words in their own language that are the same there", () => {
    expect(same(en)).toEqual(["Hey!", "Six seven!", "Bruh!", "Sheesh!"]);
    expect(same(hr)).toEqual(["Ej!"]);
    expect(same(zh)).toEqual([]);
    expect(same(de, POLISH_SHOUTS)).toEqual([]);
  });

  it("writes Chinese in Chinese signs, and Croatian with its letters", () => {
    for (const text of values(zh)) {
      expect(text).toMatch(/\p{Script=Han}/u);
      // "NPC" is the word of the players there, too. Marks have their full width.
      expect(text.replace("NPC", "")).not.toMatch(/[a-z.,!?]/iu);
    }
    for (const text of values(hr)) expect(text).not.toMatch(/[äöüßąęłńóśźż]/iu);
    expect(values(hr).join("")).toMatch(/č.*ć|ć.*č/u);
  });
});
