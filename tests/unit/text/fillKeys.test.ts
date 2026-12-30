// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-106: each text that names a key names the one that is set, in every language.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openKeys, saveKeys } from "../../../src/input/keyStore";
import { spoken as de } from "../../../src/text/de";
import { en, english } from "../../../src/text/en";
import { enMenus } from "../../../src/text/enMenus";
import { fillKeys } from "../../../src/text/fillKeys";
import { spoken as hr } from "../../../src/text/hr";
import { onLanguage, say, setLanguage, type Spoken } from "../../../src/text/language";
import { sayMenu } from "../../../src/text/sayMenu";
import { spoken as zh } from "../../../src/text/zh";
import { controlRows, controlsMarkdown } from "../../../src/ui/helpTables";
import { keyPage } from "../input/keyPage";
import { lineText } from "./lines";

const ALL: readonly Spoken[] = [
  { language: "en", start: en, menus: enMenus, numbers: english },
  ...[hr, zh, de],
];

beforeEach(() => openKeys(keyPage()));
afterEach(async () => {
  setLanguage();
  await openKeys(keyPage());
});

describe("fillKeys (REQ-106)", () => {
  it("puts the names into texts, functions and lists, and leaves other braces alone", () => {
    const name = (id: string) => ({ use: "E", fly: "V" })[id];
    const texts = {
      ...{ one: "Press {use} or {fly}", none: "{swim} {}", list: ["{use}", "x"] },
      deep: { say: ({ place }: { place: string }) => `${place}: {use}` },
    };
    const filled = fillKeys(texts, name);
    expect([filled.one, filled.none, filled.list]).toEqual([
      ...["Press E or V", "{swim} {}", ["E", "x"]],
    ]);
    expect(filled.deep.say({ place: "Shop" })).toBe("Shop: E");
  });
});

describe("the texts with keys (REQ-106)", () => {
  it("name the standard keys first, and then the chosen ones, with everybody told", () => {
    expect(say().door.in.keys).toBe("Press E to go in");
    expect(say().chute).toBe("A/D steer · W/S faster, slower");
    const heard = vi.fn();
    const deafen = onLanguage(heard);
    saveKeys({ alone: { use: ["KeyK"], left: ["Numpad4"], enter: ["Slash"], paint: [] } });
    expect(heard).toHaveBeenCalledOnce();
    deafen();
    expect(say().door.in.keys).toBe("Press K to go in");
    expect(say().take.keys).toBe("Press / to take this car");
    expect(say().chute).toBe("Num 4/D steer · W/S faster, slower");
    expect(say().mission.news.offer.keys({ task: "Buy bread." })).toBe(
      "New errand: Buy bread. Press K to accept.",
    );
    expect(say().mission.paint.keys).toBe("Press – to paint the car");
    setLanguage(de);
    expect(say().door.out.keys).toBe("Drück K zum Hinausgehen");
    expect(sayMenu().help.rows.errand.walk).toContain("dort ist K nur die Tür");
    setLanguage(hr);
    expect(say().race.start.keys).toBe("Pritisni K i kreni u utrku");
    setLanguage(zh);
    expect(say().door.in.keys).toBe("按 K 进去");
  });

  it("have a word for the keys without a sign in each language", () => {
    const words = ALL.map((one) => {
      setLanguage(one);
      return lineText(["handbrake", "jump"]);
    });
    expect(words).toEqual([
      "Space handbrake · hold Space big jump",
      "Razmaknica ručna kočnica · drži tipku Razmaknica: velik skok",
      "空格 手刹 · 按住空格大跳",
      "Leertaste Handbremse · Leertaste halten: großer Sprung",
    ]);
  });

  it("name no key but by its place, apart from the keys of the big map and of a dialog", () => {
    /** "I", "O" and "U" are words too, and the keys of menus that stay. Every text; a function gets values without a letter of its own. */
    const texts = (part: unknown, path = ""): [string, string][] => {
      if (typeof part === "string") return [[path, part]];
      if (typeof part === "function")
        return [
          [
            path,
            (part as (values: object) => string)(
              new Proxy({}, { get: (_, name) => (name === "later" ? [5] : 5) }),
            ),
          ],
        ];
      return Object.entries(part as object).flatMap(([key, one]) => texts(one, `${path}.${key}`));
    };
    const named =
      /(?<![\p{L}\p{N}{/?=„“"])([B-HJ-NP-TV-Z]|WASD|[A-Z]\/[A-Z]|Shift|Space|Leertaste|[Rr]azmaknic\p{L}*|空格|Enter|Esc|回车)(?![\p{L}\p{N}}-])/u;
    for (const { language, start, menus } of ALL) {
      const left = texts({ start, menus })
        .filter(([, text]) => named.test(text))
        .map(([path]) => path)
        .filter((path) => !/keyNames\.|\.map\.(canvas|north)$|\.menus\.keys\./.test(path));
      // Esc always closes, so the row of the help names it.
      expect(left, language).toEqual([".menus.help.rows.help.keys"]);
    }
  });
});

describe("the help with own keys (REQ-106)", () => {
  const rows = () =>
    controlRows().map(({ keys, does }) =>
      [keys, ...["walk", "car", "fly"].filter((mode) => mode in does)].join(" | "),
    );

  it("has the rows of the README for the standard keys", () => {
    expect(rows().slice(0, 4)).toEqual([
      ...["W S ↑ ↓ | walk | car | fly", "S (tap) | walk", "A D ← → | walk | car | fly"],
      "Shift | walk | car | fly",
    ]);
    expect(rows()).toContain("F or Enter | walk | car");
    expect(rows()).toContain("H or Esc | walk | car | fly");
  });

  it("splits a row whose actions have different keys now, and names each", () => {
    const before = controlsMarkdown();
    saveKeys({
      alone: { boost: ["KeyK"], handbrake: ["Digit1"], forward: ["KeyI"], enter: ["Enter"] },
    });
    expect(rows().slice(0, 5)).toEqual([
      ...["I S ↓ | walk | car | fly", "S (tap) | walk", "A D ← → | walk | car | fly"],
      ...["Shift | walk | fly", "K | car"],
    ]);
    expect(rows()).toContain("Space | walk | fly");
    expect(rows()).toContain("1 | car");
    expect(rows()).toContain("Enter | walk | car");
    const boost = controlRows().find(({ keys }) => keys === "K");
    expect(boost).toMatchObject({
      codes: ["KeyK"],
      does: { car: expect.stringMatching(/^boost/) as string },
    });
    // The README has the standard keys, whatever this browser keeps.
    expect(controlsMarkdown()).toBe(before);
    setLanguage(de);
    saveKeys({});
    expect(rows()).toContain("F oder Enter | walk | car");
    setLanguage(zh);
    expect(rows()).toContain("F 或 Enter | walk | car");
  });

  it("shows a dash for an action without a key", () => {
    saveKeys({ alone: { picnic: [] } });
    expect(rows()).toContain("– | walk");
  });
});
