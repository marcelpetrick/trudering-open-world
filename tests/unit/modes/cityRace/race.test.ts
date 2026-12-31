// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the city race without a picture: grid, countdown, gates in order, laps, clock, pause, giving up,
// the finish of each racer, and the results.
import { describe, expect, it } from "vitest";
import { STEP } from "../../../../src/game/walker";
import type { Course, Place } from "../../../../src/modes/cityRace/course";
import { crossing } from "../../../../src/modes/cityRace/crossing";
import type { CityRaceEvent } from "../../../../src/modes/cityRace/events";
import {
  createCityRace,
  GIVE_UP_STEPS,
  LONGEST_WAY,
  STEPS_PER_SECOND,
  type CityRace,
} from "../../../../src/modes/cityRace/race";
import { createRng } from "../../../../src/rng";

const at = (x: number, z: number): Place => ({ x, z });
/** Three gates on the x axis, all passed along z; the first one is the start line. */
const course: Course = {
  ...{ id: "test", laps: 3 },
  gates: [0, 100, 200].map((x) => ({ x, z: 0, heading: 0, width: 6, road: 5 })),
};
const GRID = [at(1, -3), at(-1, -3)];
const COUNTDOWN = 5 * STEPS_PER_SECOND + 1;

/** Plays the race; a racer who is not named stays where they are. */
function play(places: readonly Place[] = GRID, on: Course = course) {
  const race = createCityRace(on, places);
  const now = [...places];
  const step = (
    moves: Readonly<Record<number, Place>> = {},
    givesUp: readonly number[] = [],
  ): readonly CityRaceEvent[] => {
    for (const [racer, place] of Object.entries(moves)) now[Number(racer)] = place;
    return race.step(now.map((place, racer) => ({ place, givesUp: givesUp.includes(racer) })));
  };
  /** Over the line of a gate in one step, with this share of it before the line. */
  const cross = (racer: number, gate: number, share = 0.5, side = 1) => {
    // To the place before the line without a way over it.
    step({ [racer]: at(gate * 100 + 50, 0) });
    step({ [racer]: at(gate * 100, -share * side) });
    return step({ [racer]: at(gate * 100, (1 - share) * side) });
  };
  const wait = (steps: number, givesUp: readonly number[] = []) =>
    Array.from({ length: steps }, () => step({}, givesUp)).flat();
  const go = () => {
    race.start();
    return wait(COUNTDOWN);
  };
  /** All gates but the last crossing of the finish. */
  const nearlyDone = (racer: number) => {
    for (let count = 0; count < 9; count++) cross(racer, count % 3);
  };
  return { race, step, cross, wait, go, nearlyDone };
}
const racer = (race: CityRace, id: number) => race.racers[id];
const kinds = (events: readonly CityRaceEvent[]) => events.map(({ kind }) => kind);

describe("the grid and the countdown", () => {
  it("counts in the steps of the game", () => {
    expect(STEPS_PER_SECOND).toBe(Math.round(1 / STEP));
    expect(GIVE_UP_STEPS).toBe(3 * STEPS_PER_SECOND);
  });

  it("waits on the grid until somebody starts", () => {
    const { race, step, wait } = play();
    expect(wait(1000)).toEqual([]);
    expect(step({ 0: at(0, 3) })).toEqual([]);
    expect([race.phase, race.holds, race.seconds]).toEqual(["grid", true, 0]);
    expect(race.racers).toEqual(
      [0, 1].map(() => ({
        ...{ status: "racing", laps: 0, next: 0, seconds: undefined, givingUp: 0 },
      })),
    );
  });

  it("says 5, 4, 3, 2, 1 and START, each a full second, and holds both until then", () => {
    const { race, step } = play();
    race.start();
    expect(race.phase).toBe("countdown");
    const heard: [number, CityRaceEvent][] = [];
    for (let count = 1; count <= COUNTDOWN; count++) {
      expect(race.holds).toBe(true);
      for (const event of step()) heard.push([count, event]);
    }
    expect(heard).toEqual([
      [1, { kind: "count", left: 5 }],
      [61, { kind: "count", left: 4 }],
      [121, { kind: "count", left: 3 }],
      [181, { kind: "count", left: 2 }],
      [241, { kind: "count", left: 1 }],
      [301, { kind: "start" }],
    ]);
    // The cars go in the next step, and the clock begins with it.
    expect([race.phase, race.holds, race.seconds]).toEqual(["running", false, 0]);
    expect(step()).toEqual([]);
    expect(race.seconds).toBe(1 / 60);
  });

  it("starts once, also when both press, and not again while it runs", () => {
    const { race, wait } = play();
    race.start();
    wait(100);
    race.start();
    expect(wait(COUNTDOWN - 100).at(-1)).toEqual({ kind: "start" });
    race.start();
    expect(race.phase).toBe("running");
  });

  it("counts no way over the line before START", () => {
    const { race, step, wait } = play();
    race.start();
    step({ 0: at(0, 3) });
    step({ 0: at(0, -3) });
    wait(COUNTDOWN - 2);
    expect(race.phase).toBe("running");
    expect(racer(race, 0)?.next).toBe(0);
  });
});

describe("the gates", () => {
  it("begin with the start line, which earns no lap", () => {
    const { race, go, step } = play();
    go();
    // From z = -3 to 1: three quarters of the first step.
    expect(step({ 0: at(1, 1) })).toEqual([{ kind: "gate", racer: 0, gate: 0, seconds: 0.0125 }]);
    expect(racer(race, 0)).toMatchObject({ laps: 0, next: 1 });
    // The rival did not cross it.
    expect(racer(race, 1)).toMatchObject({ laps: 0, next: 0 });
  });

  it("count in order and from both sides, and a lap ends at the line", () => {
    const { race, go, cross } = play();
    go();
    expect(cross(0, 0, 0.5, -1)).toMatchObject([{ kind: "gate", gate: 0 }]);
    expect(cross(0, 1, 0.5, 1)).toMatchObject([{ kind: "gate", gate: 1 }]);
    expect(cross(0, 2, 0.5, -1)).toMatchObject([{ kind: "gate", gate: 2 }]);
    expect(racer(race, 0)).toMatchObject({ laps: 0, next: 0 });
    // 12 steps; half of the last one is before the line.
    expect(cross(0, 0, 0.5, 1)).toEqual([{ kind: "lap", racer: 0, lap: 1, seconds: 0.191667 }]);
    expect(racer(race, 0)).toMatchObject({ laps: 1, next: 1, status: "racing" });
  });

  it("do nothing in the wrong order", () => {
    const { race, go, cross } = play();
    go();
    expect(cross(0, 1)).toEqual([]);
    expect(cross(0, 2)).toEqual([]);
    expect(racer(race, 0)?.next).toBe(0);
    cross(0, 0);
    expect(cross(0, 2)).toEqual([]);
    expect(racer(race, 0)).toMatchObject({ laps: 0, next: 1 });
  });

  it("give nothing to a racer who waits under one or goes back and forth", () => {
    const { race, go, cross, step, wait } = play();
    go();
    cross(0, 0);
    for (let turn = 0; turn < 50; turn++) {
      expect(step({ 0: at(0, -0.5) })).toEqual([]);
      expect(step({ 0: at(0, 0) })).toEqual([]);
      expect(step({ 0: at(0, 0.5) })).toEqual([]);
    }
    step({ 0: at(0, 0) });
    expect(wait(100)).toEqual([]);
    expect(racer(race, 0)).toMatchObject({ laps: 0, next: 1 });
  });

  it("do not count for a jump to another place, but for the way into a vehicle", () => {
    const { race, go, step } = play([at(0, -LONGEST_WAY / 2 - 0.1), at(0, -LONGEST_WAY / 2)]);
    go();
    expect(LONGEST_WAY).toBe(10);
    expect(step({ 0: at(0, LONGEST_WAY / 2), 1: at(0, LONGEST_WAY / 2) })).toMatchObject([
      { kind: "gate", racer: 1 },
    ]);
    expect(race.racers.map(({ next }) => next)).toEqual([0, 1]);
  });

  it("read the place in each step, also when the caller changes the same object", () => {
    const body = { x: 0, z: -1 };
    const race = createCityRace(course, [body]);
    race.start();
    const step = () => race.step([{ place: body, givesUp: false }]);
    for (let count = 0; count < COUNTDOWN; count++) step();
    body.z = 1;
    expect(step()).toMatchObject([{ kind: "gate", gate: 0 }]);
  });

  it("show in the order of the crossing when both cross in one step", () => {
    const { go, step } = play([at(1, -3), at(-1, -1)]);
    go();
    expect(step({ 0: at(1, 1), 1: at(-1, 3) })).toEqual([
      { kind: "gate", racer: 1, gate: 0, seconds: 0.004167 },
      { kind: "gate", racer: 0, gate: 0, seconds: 0.0125 },
    ]);
  });
});

describe("the pause", () => {
  it("stops the clock, the countdown and the gates, and goes on where it was", () => {
    const { race, wait, step } = play();
    race.start();
    wait(100);
    race.pause();
    expect([race.phase, race.holds]).toEqual(["paused", true]);
    expect(wait(500)).toEqual([]);
    race.resume();
    expect(race.phase).toBe("countdown");
    expect(wait(COUNTDOWN - 100).at(-1)).toEqual({ kind: "start" });
    wait(60);
    race.pause();
    // Nobody moves in a pause; if a place changes all the same, it is no way.
    expect(step({ 0: at(0, 3) })).toEqual([]);
    expect(race.seconds).toBe(1);
    race.resume();
    expect([race.phase, race.holds]).toEqual(["running", false]);
    expect(step()).toEqual([]);
    expect(racer(race, 0)?.next).toBe(0);
    expect(race.seconds).toBeCloseTo(61 / 60);
  });

  it("does not exist on the grid", () => {
    const { race } = play();
    race.pause();
    expect(race.phase).toBe("grid");
  });
});

describe("giving up", () => {
  it("needs the key for three seconds without a break", () => {
    const { race, go, wait } = play();
    go();
    expect(wait(GIVE_UP_STEPS - 1, [1])).toEqual([]);
    expect(racer(race, 1)?.givingUp).toBeCloseTo(179 / 180);
    wait(1);
    expect(racer(race, 1)?.givingUp).toBe(0);
    expect(wait(GIVE_UP_STEPS - 1, [1])).toEqual([]);
    expect(wait(1, [1])).toEqual([{ kind: "gaveUp", racer: 1 }]);
    expect(racer(race, 1)).toEqual({
      ...{ status: "gaveUp", laps: 0, next: undefined, seconds: undefined, givingUp: 0 },
    });
    // The other one races on, and nothing counts for this one any more.
    expect(race.phase).toBe("running");
    expect(wait(GIVE_UP_STEPS, [1])).toEqual([]);
  });

  it("begins again after a pause, and does not begin in the countdown", () => {
    const { race, wait } = play();
    race.start();
    wait(COUNTDOWN, [0]);
    expect(racer(race, 0)?.givingUp).toBe(0);
    wait(100, [0]);
    race.pause();
    race.resume();
    expect(racer(race, 0)?.givingUp).toBe(0);
    expect(wait(GIVE_UP_STEPS - 1, [0])).toEqual([]);
    expect(wait(1, [0])).toHaveLength(1);
  });

  it("ends the race without a time when nobody is left", () => {
    const { race, go, cross, wait } = play();
    go();
    cross(0, 0);
    const events = wait(GIVE_UP_STEPS, [0, 1]);
    const nothing = { place: undefined, seconds: undefined };
    expect(events).toEqual([
      { kind: "gaveUp", racer: 0 },
      { kind: "gaveUp", racer: 1 },
      {
        kind: "results",
        standings: [
          { racer: 0, ...nothing },
          { racer: 1, ...nothing },
        ],
      },
    ]);
    expect([race.phase, race.holds]).toEqual(["results", true]);
  });

  it("comes too late in the step of the finish", () => {
    const { race, go, nearlyDone, step, wait } = play([at(0, -3)]);
    go();
    nearlyDone(0);
    step({ 0: at(50, -0.5) });
    step({ 0: at(0, -0.5) });
    expect(wait(GIVE_UP_STEPS - 1, [0])).toEqual([]);
    expect(kinds(step({ 0: at(0, 0.5) }, [0]))).toEqual(["lap", "finish", "results"]);
    expect(racer(race, 0)?.status).toBe("finished");
  });
});

describe("the finish", () => {
  it("comes after three laps, and the runner-up may finish", () => {
    const { race, go, nearlyDone, cross, wait } = play();
    go();
    nearlyDone(0);
    nearlyDone(1);
    expect(racer(race, 0)).toMatchObject({ laps: 2, next: 0 });
    // 57 steps, and a quarter of the last one.
    expect(cross(0, 0, 0.25)).toEqual([
      { kind: "lap", racer: 0, lap: 3, seconds: 0.9375 },
      { kind: "finish", racer: 0, place: 1, seconds: 0.9375 },
    ]);
    expect(racer(race, 0)).toEqual({
      ...{ status: "finished", laps: 3, next: undefined, seconds: 0.9375, givingUp: 0 },
    });
    expect([race.phase, race.holds]).toEqual(["running", false]);
    // The winner earns nothing more, and cannot give up.
    expect(cross(0, 1)).toEqual([]);
    expect(wait(GIVE_UP_STEPS, [0])).toEqual([]);
    // Step 243, and three quarters of it.
    const seconds = 4.045833;
    expect(cross(1, 0, 0.75)).toEqual([
      { kind: "lap", racer: 1, lap: 3, seconds },
      { kind: "finish", racer: 1, place: 2, seconds },
      {
        kind: "results",
        standings: [
          { racer: 0, place: 1, seconds: 0.9375 },
          { racer: 1, place: 2, seconds },
        ],
      },
    ]);
    expect(race.phase).toBe("results");
    // It is over: the clock stands, and pause and start do nothing.
    const { seconds: end } = race;
    expect(wait(10)).toEqual([]);
    race.pause();
    race.start();
    expect([race.phase, race.seconds]).toEqual(["results", end]);
  });

  /** Both cross the finish in one step, red and blue with these shares before the line. */
  function together(red: number, blue: number) {
    const { go, nearlyDone, step } = play();
    go();
    nearlyDone(0);
    nearlyDone(1);
    step({ 0: at(50, 0), 1: at(50, 0) });
    step({ 0: at(1, -red), 1: at(-1, -blue) });
    return step({ 0: at(1, 1 - red), 1: at(-1, 1 - blue) });
  }

  it("takes the share of the step when both finish in the same one", () => {
    const events = together(0.51, 0.5);
    expect(kinds(events)).toEqual(["lap", "lap", "finish", "finish", "results"]);
    expect(events.slice(2, 4)).toMatchObject([
      { racer: 1, place: 1 },
      { racer: 0, place: 2 },
    ]);
    const [blue, red] = events.slice(2, 4) as { seconds: number }[];
    expect(
      (red as { seconds: number }).seconds - (blue as { seconds: number }).seconds,
    ).toBeCloseTo(0.01 / 60, 5);
    expect(events.at(-1)).toMatchObject({ standings: [{ racer: 1 }, { racer: 0 }] });
  });

  it("is a draw at the same time", () => {
    const events = together(0.25, 0.25);
    expect(kinds(events)).toEqual(["lap", "lap", "finish", "finish", "draw", "results"]);
    expect(events.slice(2)).toMatchObject([
      { racer: 0, place: 1 },
      { racer: 1, place: 1 },
      { racers: [0, 1], place: 1 },
      {
        standings: [
          { racer: 0, place: 1 },
          { racer: 1, place: 1 },
        ],
      },
    ]);
  });

  it("is a draw too at the seam of two steps, and does not hang on the last digit", () => {
    const { go, nearlyDone, step } = play();
    go();
    nearlyDone(0);
    nearlyDone(1);
    step({ 0: at(50, 0), 1: at(50, 0) });
    // Red reaches the line at the end of a step; blue comes from the other side and leaves it then.
    step({ 0: at(0, -1), 1: at(0, 1) });
    expect(kinds(step({ 0: at(0, 0), 1: at(0, 1e-12) }))).toEqual(["lap", "finish"]);
    expect(step({ 1: at(0, -1) })).toMatchObject([
      { kind: "lap" },
      { kind: "finish", place: 1 },
      { kind: "draw", racers: [0, 1], place: 1 },
      { kind: "results" },
    ]);
  });

  it("puts who gave up behind all others, for any number of racers", () => {
    const { race, go, nearlyDone, cross, wait } = play([at(0, -3), at(0, -3), at(0, -3)]);
    go();
    wait(GIVE_UP_STEPS, [0]);
    nearlyDone(1);
    nearlyDone(2);
    cross(2, 0);
    expect(cross(1, 0).at(-1)).toMatchObject({
      kind: "results",
      standings: [
        { racer: 2, place: 1 },
        { racer: 1, place: 2 },
        { racer: 0, place: undefined, seconds: undefined },
      ],
    });
    expect(race.phase).toBe("results");
  });

  it("comes with the giving up of the last one, too", () => {
    const { go, nearlyDone, cross, wait } = play();
    go();
    nearlyDone(0);
    cross(0, 0);
    expect(kinds(wait(GIVE_UP_STEPS, [1]))).toEqual(["gaveUp", "results"]);
  });
});

describe.each([7, 104, 20261230])("two racers on wild ways, seed %i", (seed) => {
  it("get exactly the gates that they crossed in order, and nobody changes the race of the other", () => {
    const small: Course = {
      ...{ id: "small", laps: 3 },
      gates: [
        { x: 0, z: 0, heading: 0, width: 5, road: 4 },
        { x: 12, z: 4, heading: 1.1, width: 6, road: 4 },
        { x: 3, z: 14, heading: -2, width: 5, road: 4 },
      ],
    };
    const rng = createRng(seed);
    const places = [at(0, -2), at(1, -2)];
    const both = play(places, small);
    both.go();
    const count = [0, 0];
    let finished = 0;
    for (let turn = 0; turn < 60_000 && both.race.phase === "running"; turn++) {
      const moves = places.map((from, id) => {
        const to = at(
          Math.min(16, Math.max(-4, from.x + rng.range(-2, 2))),
          Math.min(18, Math.max(-4, from.z + rng.range(-2, 2))),
        );
        const gate = small.gates[(count[id] as number) % 3] as Course["gates"][number];
        if ((count[id] as number) < 10 && crossing(gate, from, to) !== undefined)
          count[id] = (count[id] as number) + 1;
        places[id] = to;
        return to;
      });
      finished += kinds(both.step(Object.fromEntries(moves.entries()))).filter(
        (kind) => kind === "finish",
      ).length;
      expect(both.race.racers.map(({ laps }) => laps)).toEqual(
        count.map((gates) => Math.max(0, Math.ceil(gates / 3) - 1)),
      );
    }
    expect(both.race.phase).toBe("results");
    expect(count).toEqual([10, 10]);
    expect(finished).toBe(2);
  });
});
