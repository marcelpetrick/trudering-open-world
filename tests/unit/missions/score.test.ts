// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: points by time against a fair target time, and the local high score list.
import { describe, expect, it, vi } from "vitest";
import { RUN_SPEED, WALK_SPEED } from "../../../src/game/walker";
import {
  createHighScores,
  HIGH_SCORE_KEY,
  pointsFor,
  targetSeconds,
  type HighScore,
} from "../../../src/missions/score";
import { blocked, memory } from "./fixtures";

const KMH = 1 / 3.6;

describe("the target time", () => {
  it("is 15 s plus 1 s per 3 m on foot", () => {
    expect(targetSeconds(900, 0)).toBeCloseTo(315, 9);
  });

  it("is 15 s plus 1 s per 10 m in the car", () => {
    expect(targetSeconds(900, 900)).toBeCloseTo(105, 9);
  });

  it("mixes both by the metres driven", () => {
    expect(targetSeconds(900, 300)).toBeCloseTo(15 + 30 + 200, 9);
  });

  it("does not fall any more when the car drives a longer way than the streets need", () => {
    expect(targetSeconds(900, 901)).toBeCloseTo(105, 9);
    expect(targetSeconds(900, 5000)).toBeCloseTo(105, 9);
  });
});

describe("the points", () => {
  it.each([
    [1, 1000],
    [75, 1000],
    [76, 994],
    [100, 857],
    [162.5, 500],
    [249, 6],
    [250, 0],
    [900, 0],
  ])("for %d s against a target of 100 s are %d", (seconds, points) => {
    expect(pointsFor(seconds, 100)).toBe(points);
  });

  it.each([400, 1000, 3000])("are fair on foot and by car over %d m", (metres) => {
    const onFoot = (speed: number) => pointsFor(metres / speed, targetSeconds(metres, 0));
    const byCar = (kmh: number) => pointsFor(metres / (kmh * KMH), targetSeconds(metres, metres));
    // Running all the way and driving at 48 km/h on average both give the full points.
    expect(onFoot(RUN_SPEED)).toBe(1000);
    expect(byCar(48)).toBe(1000);
    // A walk and a slow drive still give some points.
    expect(onFoot(WALK_SPEED)).toBeGreaterThan(150);
    expect(onFoot(WALK_SPEED)).toBeLessThan(500);
    expect(byCar(18)).toBeGreaterThan(250);
    expect(byCar(18)).toBeLessThan(600);
  });

  it("never grow with a detour, on foot or in the car", () => {
    const direct = pointsFor(150, targetSeconds(1000, 1000));
    expect(pointsFor(150 + 100 / RUN_SPEED, targetSeconds(1000, 1000))).toBeLessThan(direct);
    expect(pointsFor(150, targetSeconds(1000, 1200))).toBe(direct);
  });
});

const score = (points: number, seconds = 60, place = "Kreitmaier"): HighScore => ({
  errand: "bread",
  place,
  points,
  seconds,
});

describe("the high score list", () => {
  it("starts empty and keeps the best first", () => {
    const storage = memory();
    const scores = createHighScores(() => storage);
    expect(scores.list).toEqual([]);
    expect(scores.add(score(500))).toBe(1);
    expect(scores.add(score(700))).toBe(1);
    expect(scores.add(score(600))).toBe(2);
    expect(scores.list.map(({ points }) => points)).toEqual([700, 600, 500]);
    expect(HIGH_SCORE_KEY).toBe("trudering-open-world.mission-scores");
    expect(JSON.parse(storage.values.get(HIGH_SCORE_KEY) ?? "")).toEqual(scores.list);
  });

  it("puts the shorter time first at equal points and the older entry first at equal times", () => {
    const scores = createHighScores(() => memory());
    scores.add(score(500, 60, "first"));
    expect(scores.add(score(500, 60, "second"))).toBe(2);
    expect(scores.add(score(500, 59, "fast"))).toBe(1);
    expect(scores.add(score(500, 61, "slow"))).toBe(4);
    expect(scores.list.map(({ place }) => place)).toEqual(["fast", "first", "second", "slow"]);
  });

  it("keeps ten entries and gives no rank to an eleventh", () => {
    const scores = createHighScores(() => memory());
    for (let points = 100; points <= 1000; points += 100) scores.add(score(points));
    expect(scores.list).toHaveLength(10);
    expect(scores.add(score(99))).toBeUndefined();
    expect(scores.list.at(-1)?.points).toBe(100);
    expect(scores.add(score(101))).toBe(10);
    expect(scores.list).toHaveLength(10);
    expect(scores.list.at(-1)?.points).toBe(101);
  });

  it("is there again after a reload, with names in any script", () => {
    const storage = memory();
    createHighScores(() => storage).add(score(800, 71.5, "Bäckerei Müller 🥨"));
    expect(createHighScores(() => storage).list).toEqual([score(800, 71.5, "Bäckerei Müller 🥨")]);
  });

  it.each([
    ["no JSON", "{"],
    ["no list", '{"points":1}'],
    ["null", "null"],
    ["an entry that is no object", "[3, null]"],
    ["points above 1000", JSON.stringify([score(1001)])],
    ["points below 0", JSON.stringify([score(-1)])],
    ["points in fractions", JSON.stringify([score(1.5)])],
    ["no time", JSON.stringify([{ ...score(1), seconds: null }])],
    ["a time as text", JSON.stringify([{ ...score(1), seconds: "60" }])],
    ["a time of 0 s", JSON.stringify([score(1, 0)])],
    ["no place", JSON.stringify([{ ...score(1), place: 5 }])],
    ["an unknown errand", JSON.stringify([{ ...score(1), errand: "bank" }])],
  ])("is empty with a broken storage: %s", (_name, stored) => {
    expect(createHighScores(() => memory({ [HIGH_SCORE_KEY]: stored })).list).toEqual([]);
  });

  it("keeps the good entries beside broken ones", () => {
    const stored = JSON.stringify([null, 3, score(1001), score(400), "🍞"]);
    expect(createHighScores(() => memory({ [HIGH_SCORE_KEY]: stored })).list).toEqual([score(400)]);
  });

  it("sorts and cuts a stored list, and accepts the limits 0 and 1000", () => {
    const stored = [score(0), ...Array.from({ length: 10 }, () => score(5)), score(1000)];
    const scores = createHighScores(() => memory({ [HIGH_SCORE_KEY]: JSON.stringify(stored) }));
    expect(scores.list.map(({ points }) => points)).toEqual([1000, 5, 5, 5, 5, 5, 5, 5, 5, 5]);
    const zero = memory({ [HIGH_SCORE_KEY]: JSON.stringify([score(0)]) });
    expect(createHighScores(() => zero).list).toEqual([score(0)]);
  });

  it("works without a storage until the page closes", () => {
    const setItem = vi.fn(blocked);
    for (const storage of [blocked, () => ({ getItem: () => null, setItem })]) {
      const scores = createHighScores(storage);
      expect(scores.list).toEqual([]);
      expect(scores.add(score(500))).toBe(1);
      expect(scores.list).toEqual([score(500)]);
    }
    expect(setItem).toHaveBeenCalledOnce();
  });
});
