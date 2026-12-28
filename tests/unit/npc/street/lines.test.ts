// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088: the lines after a near miss, a crash, a broken thing and a second meeting.
import { describe, expect, it } from "vitest";
import { DRIVER_LINES } from "../../../../src/npc/drivers";
import type { Damage } from "../../../../src/npc/street/incidents";
import { POLISH_SHOUTS, STREET_LINES } from "../../../../src/npc/street/lines";
import { createVoices, type Pool } from "../../../../src/npc/street/voices";

const { W, ...pools } = STREET_LINES;
const lists = { ...pools, ...W };
const all = Object.values(lists).flat();
const graphemes = (text: string) =>
  [...new Intl.Segmenter("de", { granularity: "grapheme" }).segment(text)].length;

/** The rows of a long bubble: at most 22 graphemes in each, broken at spaces. */
function rows(text: string): string[] {
  const done: string[] = [];
  for (const word of text.split(" ")) {
    const longer = `${done.at(-1) ?? ""} ${word}`;
    if (done.length > 0 && graphemes(longer) <= 22) done[done.length - 1] = longer;
    else done.push(word);
  }
  return done;
}

describe("REQ-088 the lines in the street", () => {
  it("has the lines of the request, letter by letter", () => {
    // The table of CR-08 in docs/change-requests-2026-12-26.md, from the top.
    expect([pools.M, pools.D, pools.R, pools.T].map(([{ de, pl }]) => [de, pl])).toEqual([
      ["Und ich zahl sonst Eintritt für die Achterbahn.", "A ja jeszcze płacę za kolejkę górską…"],
      ["Alles dran, Waldi? Gut. Bei mir auch.", "Wszystkie łapy całe, Fafik? U mnie też."],
      ["Wolltest du mit? Ich hab auch Türen!", "Podwieźć cię? Przecież mam drzwi!"],
      [
        "Mei. Jetzt ist die andere Seite zu glatt.",
        "No pięknie. Teraz z drugiej strony jest za gładko.",
      ],
    ]);
    // The text below the table.
    expect(W.hedge[0].de).toBe("Die Hecke hat dir doch nix getan!");
    // In dialect, whoever says it.
    expect(pools.S.map(({ de, pl }) => [de, pl])).toEqual([
      ["erstmal eene rochn", "erstmal eene rochn"],
    ]);
  });

  it("has enough lines for each occasion", () => {
    expect(
      Object.fromEntries(Object.entries(lists).map(([key, { length }]) => [key, length])),
    ).toEqual({
      ...{ M: 13, D: 13, R: 13, C: 12, T: 13, S: 1, A: 4 },
      ...{ hedge: 4, fence: 3, sign: 2, post: 2, tree: 2, parked: 2, other: 3 },
    });
  });

  it("names each line by its occasion and its number in the list", () => {
    const names: Record<Exclude<Pool, "W"> | Damage, string> = {
      ...{ M: "nearMiss", D: "dogNearMiss", R: "rearEnd", C: "crash", T: "dent" },
      ...{ S: "smoke", A: "again", hedge: "hedge", fence: "fence", sign: "sign" },
      ...{ post: "post", tree: "tree", parked: "parked", other: "other" },
    };
    for (const [key, lines] of Object.entries(lists)) {
      const occasion = names[key as keyof typeof names];
      expect(lines.map((line) => [line.id, line.occasion])).toEqual(
        lines.map((_, n) => [`${occasion}-${n + 1}`, occasion]),
      );
    }
  });

  it("knows how long each line lasts, by its visible characters", () => {
    // 47 graphemes; 37 of them.
    expect(pools.M[0].seconds.de).toBeCloseTo(4.02, 9);
    expect(pools.M[0].seconds.pl).toBeCloseTo(3.42, 9);
    // 13 graphemes would be 1.98 s: the shortest time counts.
    expect(pools.C[3].seconds).toEqual({ de: 2, pl: 2 });
    for (const { de, pl, seconds } of all) {
      expect(seconds.de).toBeCloseTo(Math.max(2, 1.2 + 0.06 * graphemes(de)), 9);
      expect(seconds.pl).toBeCloseTo(Math.max(2, 1.2 + 0.06 * graphemes(pl)), 9);
    }
  });

  it("fits a long bubble: at most 50 characters in three rows of 22", () => {
    expect(rows("Zwölf Boxkämpfer jagen Viktor")).toEqual(["Zwölf Boxkämpfer jagen", "Viktor"]);
    for (const text of all.flatMap(({ de, pl }) => [de, pl])) {
      expect(text).toBe(text.normalize("NFC").trim());
      expect(graphemes(text), text).toBeLessThanOrEqual(50);
      expect(rows(text).length, text).toBeLessThanOrEqual(3);
      for (const row of rows(text)) expect(graphemes(row), text).toBeLessThanOrEqual(22);
    }
  });

  it("has no line twice, as the German line is the key of the subtitle", () => {
    expect(new Set(all.map(({ de }) => de)).size).toBe(all.length);
    expect(new Set(all.map(({ pl }) => pl)).size).toBe(all.length);
    // Only the line of the cigarette is the same in both languages.
    expect(all.filter(({ de, pl }) => de === pl).map(({ id }) => id)).toEqual(["smoke-1"]);
  });

  it("says in Polish what the German line means (CR-06)", () => {
    const polish = (id: string) => all.find((line) => line.id === id)?.pl;
    // Today, not every day.
    expect(polish("nearMiss-9")).toBe("I po to człowiek dziś wstał z łóżka.");
    expect(polish("nearMiss-12")).toBe("Kierunkowskaz też by się przydał.");
    // The engine runs; the car does not drive.
    expect(polish("rearEnd-5")).toBe("Pchać? Przecież jest na chodzie!");
    expect(polish("crash-8")).toBe("Otwórz oczy, ej!");
    // Before you, not in front of you.
    expect(polish("fence-1")).toBe("Ten płot stał tu już przed tobą!");
    // The car stood there; nobody was about to park it.
    expect(polish("parked-1")).toBe("Przecież to auto tu tylko stało!");
    // To nail on; "pozbijać" is also to smash one after the other.
    expect(polish("fence-3")).toBe("A kto to teraz poprzybija?");
    // The car is "auto" in every line, so its adjective is neuter.
    expect(polish("dent-10")).toBe("Opływowe. Przynajmniej tyłem.");
  });

  it("keeps the complaints that the drivers have today, in their order", () => {
    expect(pools.C.map(({ de }) => de)).toEqual(DRIVER_LINES);
  });

  it("has short Polish shouts that fit a small bubble", () => {
    expect(POLISH_SHOUTS).toHaveLength(6);
    for (const shout of POLISH_SHOUTS) {
      expect(shout).toBe(shout.normalize("NFC"));
      expect(graphemes(shout)).toBeLessThanOrEqual(16);
    }
  });

  it("feeds the voices: somebody at a broken fence says a line about the fence", () => {
    const said: string[] = [];
    const stage = { say: (line: { de: string }) => said.push(line.de), hush: () => undefined };
    const voices = createVoices(1, STREET_LINES, stage);
    const about = { what: "fence" as const, spoken: false };
    voices.ask({ manner: "witness", pool: "W", speaker: 1, at: () => ({ x: 0, z: 0 }), about });
    voices.step(1 / 60, false);
    expect(said).toHaveLength(1);
    expect(W.fence.map(({ de }) => de)).toContain(said[0]);
  });
});
