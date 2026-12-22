// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: points by time against a fair target time, and the local high score list.
import { describe, expect, it, vi } from "vitest";
import { RUN_SPEED, WALK_SPEED } from "../../../src/game/walker";
import { POGO_RUN_SPEED, POGO_SPEED } from "../../../src/pogo/physics";
import {
  createHighScores,
  HIGH_SCORE_KEY,
  pointsFor,
  targetSeconds,
  type HighScore,
  type Moved,
} from "../../../src/missions/score";
import { blocked, memory } from "./fixtures";

/**
 * An errand of so many street metres: 1 checkpoint for a one-way task, 2 for there and back. The
 * limit of 48 km/h gives the car 1 s per 10 m.
 */
const target = (streetMetres: number, moved: Partial<Moved>, checkpoints = 2, kmh = 48) =>
  targetSeconds(
    {
      streetMetres,
      limitSeconds: streetMetres / (kmh / 3.6),
      checkpoints: Array.from({ length: checkpoints }, () => ({})),
    },
    { footMetres: 0, pogoMetres: 0, carMetres: 0, ...moved },
  );

describe("the target time", () => {
  it("is 1 s per 3 m on foot", () => {
    expect(target(900, { footMetres: 900 })).toBeCloseTo(300, 9);
  });

  it("is 1 s per 4.2 m on the pogo stick", () => {
    expect(target(840, { pogoMetres: 840 })).toBeCloseTo(200, 9);
  });

  it("is 4/3 of the time at the limits in the car, 10 s to get in and 12 s per checkpoint", () => {
    expect(target(900, { carMetres: 900 })).toBeCloseTo(90 + 34, 9);
    expect(target(900, { carMetres: 900 }, 1)).toBeCloseTo(90 + 22, 9);
    // 900 m take 108 s at 30 km/h.
    expect(target(900, { carMetres: 900 }, 2, 30)).toBeCloseTo(144 + 34, 9);
    expect(target(900, { carMetres: 450 }, 2, 30)).toBeCloseTo((144 + 34) / 2, 9);
  });

  it("mixes both by the metres moved; the fixed time goes by the share of the car", () => {
    expect(target(900, { carMetres: 300, footMetres: 600 })).toBeCloseTo(30 + 34 / 3 + 200, 9);
    // A metre in the car is not worth the whole fixed time.
    expect(target(900, { carMetres: 1, footMetres: 899 })).toBeLessThan(300);
    const all = { carMetres: 300, pogoMetres: 420, footMetres: 180 };
    expect(target(900, all)).toBeCloseTo(30 + 34 / 3 + 100 + 60, 9);
  });

  it("counts only metres that the player moved", () => {
    expect(target(2000, { carMetres: 1600 })).toBeCloseTo(160 + 27.2, 9);
    expect(target(2000, { carMetres: 1600, footMetres: 100 })).toBeCloseTo(160 + 27.2 + 100 / 3, 9);
    expect(target(2000, {})).toBe(0);
  });

  it("does not grow with a detour past the way over the streets", () => {
    expect(target(900, { carMetres: 901 })).toBeCloseTo(124, 9);
    expect(target(900, { carMetres: 5000, footMetres: 500 })).toBeCloseTo(124, 9);
    expect(target(900, { footMetres: 901 })).toBeCloseTo(300, 9);
    expect(target(900, { carMetres: 300, footMetres: 5000 })).toBeCloseTo(230 + 34 / 3, 9);
    expect(target(840, { pogoMetres: 841 })).toBeCloseTo(200, 9);
    // The car counts first, then the stick, then the walk.
    expect(target(900, { carMetres: 900, pogoMetres: 500 })).toBeCloseTo(124, 9);
    expect(target(840, { pogoMetres: 420, footMetres: 5000 })).toBeCloseTo(100 + 140, 9);
  });
});

describe("the points", () => {
  it.each([
    [1, 1000],
    [60, 1000],
    [61, 995],
    [75, 921],
    [100, 789],
    [155, 500],
    [249, 5],
    [250, 0],
    [900, 0],
  ])("for %d s against a target of 100 s are %d", (seconds, points) => {
    expect(pointsFor(seconds, 100)).toBe(points);
  });

  it("are 0 without a target, as after a flight to every checkpoint", () => {
    expect(pointsFor(5, 0)).toBe(0);
  });

  it.each([100, 400, 1000, 3000])(
    "on foot over %d m are 921 for a run without a stop",
    (metres) => {
      const onFoot = (speed: number) =>
        pointsFor(metres / speed, target(metres, { footMetres: metres }));
      expect(onFoot(RUN_SPEED)).toBe(921);
      // The full points need a quarter more speed than a run.
      expect(onFoot(RUN_SPEED * 1.24)).toBeLessThan(1000);
      expect(onFoot(RUN_SPEED * 1.25)).toBe(1000);
      expect(onFoot(WALK_SPEED)).toBe(188);
    },
  );

  it.each([100, 400, 1000, 3000])(
    "on the pogo stick over %d m are as many as for a run: finding #2 of the second review",
    (metres) => {
      const onStick = (speed: number) =>
        pointsFor(metres / speed, target(metres, { pogoMetres: metres }));
      expect(onStick(POGO_RUN_SPEED)).toBe(921);
      // The speed that the review measured on flat ground.
      expect(onStick(5.56)).toBe(918);
      expect(onStick(POGO_SPEED)).toBe(432);
    },
  );

  it("do not reward a drive that cuts the way short: finding #3 of the review", () => {
    // 2000 m over the streets in 230 s, or 1600 m across open ground in the same time.
    const streets = pointsFor(230, target(2000, { carMetres: 2000 }));
    const short = pointsFor(230, target(2000, { carMetres: 1600 }));
    expect(streets).toBe(798);
    expect(short).toBe(669);
  });

  it("never grow with a detour, on foot or in the car", () => {
    const run = (metres: number) =>
      pointsFor(metres / RUN_SPEED, target(1000, { footMetres: metres }));
    expect(run(1100)).toBeLessThan(run(1000));
    const drive = (metres: number) => pointsFor(metres / 12, target(1000, { carMetres: metres }));
    expect(drive(1200)).toBeLessThan(drive(1000));
  });
});

const score = (points: number, seconds = 60, place = "Kreitmaier"): HighScore => ({
  errand: "bread",
  place,
  points,
  seconds,
  targetSeconds: 80,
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

  it("puts the better time against its target first at equal points", () => {
    const scores = createHighScores(() => memory());
    // 40 of 80 s is better than 30 of 50 s, though it took longer: a near shop has no advantage.
    scores.add({ ...score(1000, 30, "near"), targetSeconds: 50 });
    expect(scores.add({ ...score(1000, 40, "far"), targetSeconds: 80 })).toBe(1);
    expect(scores.list.map(({ place }) => place)).toEqual(["far", "near"]);
  });

  it("puts the shorter time first at equal targets and the older entry first at equal times", () => {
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

  it("takes no result without a target time, which a reload would drop", () => {
    const storage = memory();
    const scores = createHighScores(() => storage);
    expect(scores.add({ ...score(0), targetSeconds: 0 })).toBeUndefined();
    expect(scores.list).toEqual([]);
    expect(storage.values.size).toBe(0);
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
    ["no target time", JSON.stringify([{ ...score(1), targetSeconds: undefined }])],
    ["a target time of 0 s", JSON.stringify([{ ...score(1), targetSeconds: 0 }])],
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
