// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084, CR-06: all four languages have the same keys (the compiler checks that) and use the same
// values; every text can be shown with every number; and what a sentence calls a button is what
// stands on that button.
import { describe, expect, it } from "vitest";
import { spoken as de } from "../../../src/text/de";
import { en, english } from "../../../src/text/en";
import { enMenus } from "../../../src/text/enMenus";
import { spoken as hr } from "../../../src/text/hr";
import type { Spoken } from "../../../src/text/language";
import { spoken as zh } from "../../../src/text/zh";
import { RELEASES } from "../../../src/ui/releases";

const ENGLISH = { language: "en", start: en, menus: enMenus, numbers: english } as const;
const ALL: readonly Spoken[] = [ENGLISH, hr, zh, de];
const OTHERS = ALL.slice(1).map((one) => [one.language, one] as const);

type Text = string | ((values: object) => string);
/** Every text with its key, for example "start.touch.fly.name". */
function texts({ start, menus }: Pick<Spoken, "start" | "menus">): Map<string, Text> {
  const found = new Map<string, Text>();
  const walk = (part: object, path: string) => {
    for (const [key, value] of Object.entries(part) as [string, unknown][])
      if (typeof value === "string" || typeof value === "function")
        found.set(path + key, value as Text);
      else walk(value as object, `${path}${key}.`);
  };
  walk({ start, menus }, "");
  return found;
}

/** These values are texts; the others are numbers. A length on the map has its unit already. */
const WORDS = /^(key|goal|street|place|next|task|time|version|day|month|year|clock|zone)$/;
/** The values that a text asks for: what it reads, and what it then says. */
function shown(key: string, text: Text, numberOf: (index: number) => number) {
  if (typeof text === "string") return { said: text, values: [] };
  const asked = new Map<string, string | number | number[]>();
  const values = new Proxy(
    {},
    {
      get(_all, name: string) {
        const words = WORDS.test(name) || (key.startsWith("start.map.") && name === "length");
        const number = numberOf(asked.size);
        if (!asked.has(name))
          asked.set(name, words ? `<${name}>` : name === "later" ? [number, number + 1] : number);
        return asked.get(name);
      },
    },
  );
  return { said: text(values), values: [...asked] };
}

describe.each(ALL.map((one) => [one.language, one] as const))("%s (REQ-084)", (_name, language) => {
  const all = texts(language);

  it("has a text for each number: 0, 1, 2, 5, 11, 21, 22 and a part of one", () => {
    expect(all.size).toBeGreaterThan(400);
    for (const [key, text] of all)
      for (const number of [0, 1, 2, 5, 11, 21, 22, 1.5]) {
        const { said } = shown(key, text, () => number);
        expect(said, key).not.toMatch(/#|NaN|undefined|null|\n| {2}/);
        expect(said, key).toBe(said.normalize("NFC"));
        // The entry without a key cap is the only empty one.
        if (!/\.line\.(look|jump)\.key$/.test(key)) expect(said.trim(), key).not.toBe("");
      }
  });

  it("says every value that it is given, and the same ones as English", () => {
    const own = texts(ENGLISH);
    for (const [key, text] of all) {
      const { said, values } = shown(key, text, (index) => 101 + index * 7);
      const wanted = shown(key, own.get(key) as Text, (index) => 101 + index * 7);
      const names = (all: typeof values) => all.map(([name]) => name).sort();
      expect(names(values), key).toEqual(names(wanted.values));
      for (const [, value] of values)
        for (const one of [value].flat()) expect(said, key).toContain(String(one));
    }
  });

  it("calls the buttons by the words that stand on them", () => {
    const { start, menus } = language;
    if (!menus) throw new Error("no menus");
    const { touch, door, mission } = start;
    const { gestures, buttons } = menus.help;
    const { options } = menus;
    const uses: [string, string[]][] = [
      [door.in.touch, [touch.door.name]],
      [door.out.touch, [touch.door.name]],
      [door.feed.touch, [touch.feed.name]],
      [mission.accept.touch, [touch.accept.name]],
      [mission.stop.touch, [touch.stop.name]],
      [mission.paint.touch, [touch.paint.name]],
      [mission.news.offer.touch({ task: "" }), [touch.accept.name]],
      [mission.news.confirm.touch, [touch.stop.name]],
      [mission.news.workshop.touch({ place: "" }), [touch.paint.name]],
      [
        gestures.walk.effect,
        [touch.enterCar, touch.callCar, touch.fly, touch.picnic, touch.pogo].map(
          ({ name }) => name,
        ),
      ],
      [gestures.pogo.effect, [touch.jump.name, touch.getOff.name]],
      [
        gestures.car.effect,
        [
          ...[touch.accelerate, touch.brake, touch.handbrake],
          ...[touch.exitCar, touch.repair, touch.paint],
        ].map(({ name }) => name),
      ],
      [gestures.fly.effect, [touch.ascend.name, touch.descend.name, touch.land.name]],
      [gestures.errand.gesture, [touch.accept.name]],
      [gestures.errand.effect, [touch.stop.name]],
      [gestures.door.gesture, [touch.door.name]],
      [gestures.door.effect, [touch.picnic.name]],
      [gestures.feed.gesture, [touch.feed.name]],
      [gestures.feed.effect, [touch.pogo.name]],
      [gestures.minimap.gesture, [start.map.title]],
      [gestures.settings.effect, [touch.vehicles, touch.options]],
      [
        gestures.help.effect,
        [buttons.about, buttons.map, buttons.vehicles, buttons.options, buttons.news],
      ],
      [menus.police.note, [options.policeChases.label, options.arrestScene.label]],
    ];
    for (const [sentence, names] of uses)
      for (const name of names) expect(sentence).toContain(name.replaceAll("\u00ad", ""));
  });
});

describe.each(OTHERS)("%s beside English (REQ-084)", (name, language) => {
  /** Words that are the same there, signs, units, and names. */
  const SAME: Readonly<Record<string, RegExp>> = {
    hr: /\.(buggy|bakery)$|touch\.(accelerate|stop|pogo)\.name$|supermarket$/,
    de: /mode\.bus$|\.buggy$|touch\.accelerate\.name$|touch\.pogo\.name$|(vibration)$|colours\.orange$|about\.version$/,
    zh: /^$/,
  };
  const EVERYWHERE =
    /\.key$|\.keys$|\.north$|\.unit$|cend\.name$|mode\.speed$|dial\.total$|map\.way$|options\.percent$/;

  it("has no English text left", () => {
    const own = texts(ENGLISH);
    const left = [...texts(language)]
      .filter(([key, text]) => {
        const say = (one: Text) => shown(key, one, (index) => index + 2).said;
        return say(text) === say(own.get(key) as Text);
      })
      .map(([key]) => key)
      .filter((key) => !EVERYWHERE.test(key) && !SAME[name]?.test(key));
    expect(left).toEqual([]);
  });
});

it("counts in Croatian with its three forms, in German with two", () => {
  const points = [1, 2, 5, 11, 21, 22].map((points) => hr.start.mission.points({ points }));
  expect(points).toEqual(["1 bod", "2 boda", "5 bodova", "11 bodova", "21 bod", "22 boda"]);
  expect(hr.start.mission.news.done({ time: "1:23", points: 3 })).toBe(
    "Zadatak je obavljen za 1:23: 3 boda.",
  );
  expect([1, 3].map((riders) => de.start.bus.riders({ riders }))).toEqual([
    ...["1 Fahrgast", "3 Fahrgäste"],
  ]);
  expect(zh.start.bus.riders({ riders: 3 })).toBe("3 名乘客");
  expect([de, hr, zh].map(({ start }) => start.bus.next.behind({ metres: 1240 }))).toEqual([
    "Nächste Haltestelle: 1240 m hinter dir",
    "Sljedeća stanica: 1240 m iza tebe",
    "下一站：后方 1240 m",
  ]);
});

it("says in Croatian what the English and the German text mean (CR-06)", () => {
  const { start, menus } = hr;
  // The level of the charge; "punjenje" is the loading of the tank.
  expect(start.boost.charge).toBe("Napunjenost turba");
  // "Na mene" alone is "my turn".
  expect(start.map.centre).toBe("Moja lokacija");
  expect(start.call.asNear).toBe("Tvoj auto čeka što je moguće bliže.");
  // The number of pictures has one name.
  expect(menus?.options.details({ version: "1" })).toContain(start.fps.name);
  // The key does it at the second press, not twice.
  expect(menus?.help.rows.errand.fly).toMatch(/^dva pritiska u roku od 3 s prekidaju zadatak/);
  // "Miče" is also "moves", "vrata za ulaz" the front door, "stanica" the bus stop.
  expect(start.map.canvas).toMatch(/ili ga uklanja\.$/);
  expect(start.door.in.touch).toBe("Dodirni Vrata i uđi");
  expect(start.map.errandFirst).toContain("sljedeća točka zadatka");
  // Without the comma it was "without a choice of computer".
  expect(menus?.help.quality.high).toContain("ako ništa ne odabereš, računala dobivaju");
  // "Lampa" is the one on a table.
  expect([...texts({ start, menus } as Spoken)].join("\n")).not.toMatch(/lamp(e|ama)/);
  const [newest] = RELEASES.filter(({ version }) => version === "0.35.0");
  // "Pljusak" is a shower of rain.
  expect(newest?.texts?.hr.join(" ")).not.toContain("pljusak");
});

it("writes Croatian with its own quotation marks and without a doubled direction (CR-06)", () => {
  const said = [...texts(hr)].map(([key, text]) => shown(key, text, () => 2).said);
  const news = RELEASES.flatMap((release) => release.texts?.hr ?? []);
  expect(news.length).toBeGreaterThan(10);
  for (const text of [...said, ...news]) {
    // It opens with „ and closes with ”.
    expect(text).not.toMatch(/[“"«»]/u);
    expect(text).not.toMatch(/(izađi|izvuče te) van/u);
  }
  expect(said.join("\n")).toContain("„O igri”");
});

it("writes a part of one with the comma or the point of the language, and a list with its word", () => {
  const jump = { length: 12.34, seconds: 1.5 };
  expect(ALL.map(({ start }) => start.jump.longest(jump))).toEqual([
    "Longest jump: 12.3 m in 1.5 s",
    "Najduži skok: 12,3 m za 1,5 s",
    "最远一跳：12.3 m，1.5 s",
    "Weitester Sprung: 12,3 m in 1,5 s",
  ]);
  const cars = { first: 1, later: [25, 50], more: 2, most: 10 };
  expect(ALL.map(({ menus }) => menus?.police.cars.rule(cars))).toEqual([
    "1 at once, more after 25 and 50 s; 2 more for each police car you ram, at most 10",
    "1 odmah, ostali nakon 25 i 50 s; još 2 za svaki policijski auto u koji se zabiješ, najviše 10",
    "马上来 1 辆，25和50 秒后各增加一辆；每撞一辆警车再来 2 辆，最多 10 辆",
    "1 sofort, weitere nach 25 und 50 s; dazu 2 weitere für jedes Polizeiauto, das du rammst, höchstens 10",
  ]);
});
