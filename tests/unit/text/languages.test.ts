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
import { spoken as zhSubtitles } from "../../../src/text/spoken/zh";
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
const WORDS =
  /^(key|keys|action|actions|others|goal|street|place|next|task|time|version|day|month|year|clock|zone)$/;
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
        expect(said.trim(), key).not.toBe("");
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
    const { touch, door, garage, mission, race } = start;
    const { gestures, buttons } = menus.help;
    const { options } = menus;
    const uses: [string, string[]][] = [
      [door.in.touch, [touch.door.name]],
      [door.out.touch, [touch.door.name]],
      [door.feed.touch, [touch.feed.name]],
      [garage.open.touch, [touch.garage.name]],
      [race.start.touch, [touch.race.name]],
      [race.stop.touch, [touch.stopRace.name]],
      [gestures.errand.effect, [touch.race.name]],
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
    de: /mode\.bus$|\.buggy$|touch\.accelerate\.name$|touch\.(garage|pogo)\.name$|(vibration)$|colours\.orange$|about\.version$|actions\.pause$/,
    zh: /^$/,
  };
  /** Keys that have the English word on them there too. */
  const KEYS = /^start\.keyNames\.(Enter|Backspace|Shift|Insert|Home|End)$/;
  const EVERYWHERE =
    /\.key$|\.keys$|\.north$|\.unit$|cend\.name$|mode\.speed$|dial\.total$|map\.way$|options\.percent$|menus\.keys\.done$/;

  it("has no English text left", () => {
    const own = texts(ENGLISH);
    const left = [...texts(language)]
      .filter(([key, text]) => {
        const say = (one: Text) => shown(key, one, (index) => index + 2).said;
        return say(text) === say(own.get(key) as Text);
      })
      .map(([key]) => key)
      .filter((key) => !KEYS.test(key) && !EVERYWHERE.test(key) && !SAME[name]?.test(key));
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
    "最远一跳：12.3 m，1.5 秒",
    "Weitester Sprung: 12,3 m in 1,5 s",
  ]);
  const cars = { first: 1, later: [25, 50], more: 2, most: 10 };
  expect(ALL.map(({ menus }) => menus?.police.cars.rule(cars))).toEqual([
    "1 at once, more after 25 and 50 s; 2 more for each police car you ram, at most 10",
    "1 odmah, ostali nakon 25 i 50 s; još 2 za svaki policijski auto u koji se zabiješ, najviše 10",
    "马上来 1 辆，25 和 50 秒后各增加 1 辆；每撞一辆警车再来 2 辆，最多 10 辆",
    "1 sofort, weitere nach 25 und 50 s; dazu 2 weitere für jedes Polizeiauto, das du rammst, höchstens 10",
  ]);
});

describe("the Chinese texts keep one way of writing (REQ-084)", () => {
  const values = (key: string, text: Text) =>
    // A task is a whole sentence; the other words stand for a name in Latin letters.
    shown(key, text, (index) => index + 12)
      .said.replaceAll("<task>", "去买面包。")
      .replaceAll(/<(\w+)>/g, "$1");
  const display = [...texts(zh)].map(([key, text]) => [key, values(key, text)] as const);
  const spoken = Object.entries(zhSubtitles);
  const news = RELEASES.flatMap(({ version, texts }) =>
    (texts?.zh ?? []).map((text) => [version, text] as const),
  );
  const all = [...display, ...spoken, ...news];
  const against = (rule: RegExp, texts: readonly (readonly [string, string])[]) =>
    texts.filter(([, text]) => rule.test(text));

  it("puts a space between Chinese signs and Latin letters or numbers, but not in a date", () => {
    const missing = /\p{Script=Han}[a-z0-9]|[a-z0-9%]\p{Script=Han}/iu;
    expect(against(missing, all).map(([key]) => key)).toEqual(["menus.news.time"]);
  });

  it("writes marks at their full width, without a space beside them", () => {
    expect(against(/\p{Script=Han} ?[,.!?:;()"']|[,.!?:;()"']\p{Script=Han}/u, all)).toEqual([]);
    expect(against(/ [，。！？：；（）、“”]|[，。！？：；（）、“”] /u, all)).toEqual([]);
    expect(against(/[「」『』]/u, all)).toEqual([]);
  });

  it("waits with one sign on the display, and pauses with two in speech", () => {
    expect(against(/……/u, display)).toEqual([]);
    expect(against(/(?<!…)…(?!…)/u, spoken)).toEqual([]);
  });

  it("has simplified signs only", () => {
    // GB 2312 has the simplified signs, and none that is only traditional.
    const gb2312 = new Set<string>();
    const decoder = new TextDecoder("gb2312");
    for (let row = 0xb0; row <= 0xf7; row++)
      for (let cell = 0xa1; cell <= 0xfe; cell++)
        gb2312.add(decoder.decode(new Uint8Array([row, cell])));
    expect([gb2312.has("车"), gb2312.has("車")]).toEqual([true, false]);
    const others = all.flatMap(([, text]) =>
      (text.match(/\p{Script=Han}/gu) ?? []).filter((sign) => !gb2312.has(sign)),
    );
    expect(others).toEqual([]);
  });

  it("has one word for a fence, for a second and for the player", () => {
    expect(against(/围栏/u, all)).toEqual([]);
    expect(against(/\d s(?![a-z])/u, all)).toEqual([]);
    expect(against(/您/u, [...display, ...news])).toEqual([]);
  });
});

it("says in Chinese what the English text means", () => {
  const { start, menus } = zh;
  // X changes what is in the balloons; it does not load them again.
  expect(start.line.load).toBe("切换气球");
  // To step on the gas, not to fill up the tank.
  expect(menus?.help.rows.move.car).toBe("踩油门、刹车和倒车");
  // The number of frames is not small, its letters are.
  expect(menus?.options.details({ version: "1.2.3" })).toContain("帧数以小字显示");
  // The slow time is one piece (src/police/chase.ts).
  expect(menus?.police.caught.rule({ metres: 7, kmh: 5, seconds: 1.5 })).toBe(
    "警察在你 7 m 以内，而且你的速度连续 1.5 秒低于 5 km/h；或者你在警察附近下车",
  );
  // 分 is a point and a minute, so it does not stand behind the time.
  expect(start.mission.news.done({ time: "1:23", points: 5 })).toBe(
    "任务完成，用时 1:23，得 5 分。",
  );
  // The button is meant, not the walking.
  expect(menus?.help.gestures.fly.effect).toContain("“步行”用来离开飞机");
  // The lights at the back of a car, not a traffic light; and in a hurry, not a fire.
  expect(zhSubtitles["Die roten Lichter heißen: bremsen!"]).toBe("尾灯亮红光的意思是：刹车！");
  expect(zhSubtitles["Gdzie się pali?!"]).toBe("赶着去救火吗？！");
});

it("writes German sentences by its rules", () => {
  const { start, menus } = de;
  expect(start.line.load).toBe("Ladung");
  expect(menus?.help.rows.call.walk).toContain("rufen: Es fährt zu dir;");
  // No comma before "oder" between two parts of one sentence.
  expect(menus?.police.start.rule({ hits: 4, seconds: 30 })).toBe(
    "4 Treffer an Autos, Schildern, Laternen oder Ampeln innerhalb von 30 s oder ein Strafzettel für zu hohes Tempo",
  );
  expect(menus?.police.escape.rule({ metres: 200, seconds: 10, minutes: 3 })).toBe(
    "10 s lang mehr als 200 m von allen entfernt oder 3 Minuten nach dem Beginn oder deinem letzten Treffer an einem Polizeiauto",
  );
});
