// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104, A-414, A-415: the best times stay after a reload: the fastest first, ten for each course.
import { describe, expect, it } from "vitest";
import {
  CITY_TIMES_KEY,
  createCityTimes,
  type BestTime,
} from "../../../../src/modes/cityRace/bestTimes";

function memory(start?: string) {
  const kept = new Map(start === undefined ? [] : [[CITY_TIMES_KEY, start]]);
  const storage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  return { times: () => createCityTimes(() => storage), storage, kept };
}
const time = (name: string, seconds: number, course = "city"): BestTime => ({
  ...{ course, name, seconds },
});
const stored = (times: unknown, version: unknown = 1) => JSON.stringify({ version, times });
const names = (list: readonly BestTime[]) => list.map(({ name }) => name);

describe("the best times", () => {
  it("stand with the fastest first, say the place of a new one, and stay after a reload", () => {
    const { times, kept } = memory();
    const best = times();
    expect(best.list("city")).toEqual([]);
    expect(best.add(time("Ana", 270))).toBe(1);
    expect(best.add(time("小明", 260.5))).toBe(1);
    expect(best.add(time("Zoë 🏁", 300))).toBe(3);
    expect([...kept]).toEqual([
      [
        "trudering-open-world.city-race-times",
        '{"version":1,"times":[{"course":"city","name":"小明","seconds":260.5},' +
          '{"course":"city","name":"Ana","seconds":270},{"course":"city","name":"Zoë 🏁","seconds":300}]}',
      ],
    ]);
    expect(times().list("city")).toEqual([
      { ...time("小明", 260.5), place: 1 },
      { ...time("Ana", 270), place: 2 },
      { ...time("Zoë 🏁", 300), place: 3 },
    ]);
  });

  it("share a place when they are equal, and the older one stands first", () => {
    const best = memory().times();
    best.add(time("a", 100));
    best.add(time("b", 200));
    expect(best.add(time("c", 100))).toBe(1);
    expect(best.add(time("d", 200))).toBe(3);
    expect(best.list("city").map(({ name, place }) => [name, place])).toEqual([
      ["a", 1],
      ["c", 1],
      ["b", 3],
      ["d", 3],
    ]);
  });

  it("are ten for each course", () => {
    const { times } = memory();
    const best = times();
    best.add(time("far", 999, "long"));
    for (let count = 1; count <= 10; count++) best.add(time(`${count}`, 100 + count));
    expect(best.add(time("slow", 111))).toBeUndefined();
    // It is not among the ten, but nothing got lost.
    expect(best.stored).toBe(true);
    // As fast as the last one: the older one stays.
    expect(best.add(time("same", 110))).toBeUndefined();
    expect(best.add(time("new", 109.5))).toBe(10);
    expect(names(best.list("city"))).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "new"]);
    expect(names(times().list("long"))).toEqual(["far"]);
  });

  it("keep a clean name, also an empty one", () => {
    const best = memory().times();
    best.add(time("  Zoe\u0308  the very first ", 100));
    best.add(time("  ", 200));
    expect(names(best.list("city"))).toEqual(["Zoë the very", ""]);
  });

  it("take what another window stored meanwhile", () => {
    const { times } = memory();
    const [one, two] = [times(), times()];
    one.add(time("one", 100));
    expect(two.add(time("two", 200))).toBe(2);
    expect(names(one.list("city"))).toEqual(["one", "two"]);
  });
});

describe("a storage that is not as it should be", () => {
  it.each([
    ["broken JSON", "{"],
    ["no object", "null"],
    ["a list of an unknown kind", "[]"],
    ["no version", '{"times":[{"course":"city","name":"x","seconds":1}]}'],
    ["a version that is no number", stored([time("x", 1)], "1")],
    ["no list", stored({ 0: time("x", 1) })],
  ])("starts empty with %s and is written again", (_name, text) => {
    const { times } = memory(text);
    const best = times();
    expect(best.list("city")).toEqual([]);
    expect(best.add(time("new", 100))).toBe(1);
    expect(names(times().list("city"))).toEqual(["new"]);
  });

  it("drops only the entries that are broken, and cleans, sorts and cuts the rest", () => {
    const { times } = memory(
      stored([
        ...[null, 7, "x", {}, { course: 1, name: "x", seconds: 1 }],
        ...[{ course: "city", seconds: 1 }, time("x", 0), time("x", -1)],
        ...[
          { course: "city", name: "x", seconds: "9" },
          { ...time("x", 1), seconds: null },
        ],
        ...Array.from({ length: 12 }, (_, index) => time(` name ${index} and more`, 50 - index)),
      ]),
    );
    const list = times().list("city");
    expect(list).toHaveLength(10);
    expect(list[0]).toEqual({ ...time("name 11 and", 39), place: 1 });
  });

  it("takes no time that is none", () => {
    // 1e999 is more than a number holds, so it is read as Infinity.
    const { times } = memory(
      '{"version":1,"times":[{"course":"city","name":"x","seconds":1e999}]}',
    );
    const best = times();
    expect(best.list("city")).toEqual([]);
    for (const seconds of [NaN, Infinity, 0, -1])
      expect(best.add(time("x", seconds))).toBeUndefined();
    expect(best.add(time("a", 100))).toBe(1);
    expect(names(times().list("city"))).toEqual(["a"]);
  });

  it("leaves the list of a newer version of the game alone", () => {
    const text = stored([time("x", 1)], 2);
    const { times, storage } = memory(text);
    const best = times();
    expect(best.list("city")).toEqual([]);
    expect(best.add(time("new", 100))).toBe(1);
    expect(names(best.list("city"))).toEqual(["new"]);
    expect(best.stored).toBe(false);
    expect(storage.getItem(CITY_TIMES_KEY)).toBe(text);
  });

  it("holds the times until the page closes when it is blocked", () => {
    const best = createCityTimes(() => {
      throw new Error("blocked");
    });
    expect(best.add(time("a", 100))).toBe(1);
    expect(best.add(time("b", 90))).toBe(1);
    expect(names(best.list("city"))).toEqual(["b", "a"]);
    expect(best.stored).toBe(false);
  });

  it("writes the times of a full storage as soon as there is room", () => {
    const { storage, times } = memory();
    let full = true;
    const best = createCityTimes(() => ({
      ...storage,
      setItem(key, value) {
        if (full) throw new Error("full");
        storage.setItem(key, value);
      },
    }));
    expect(best.stored).toBe(true);
    best.add(time("a", 100));
    expect(best.stored).toBe(false);
    expect(names(best.list("city"))).toEqual(["a"]);
    expect(times().list("city")).toEqual([]);
    full = false;
    best.add(time("b", 90));
    expect(best.stored).toBe(true);
    expect(names(best.list("city"))).toEqual(["b", "a"]);
    expect(names(times().list("city"))).toEqual(["b", "a"]);
  });
});
