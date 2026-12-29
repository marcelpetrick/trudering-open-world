// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the recorded runs press their keys at the same steps with one and with two steps in a
// picture, notice when they no longer do what they say, and each one has its two stored texts.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EVERY, RUNS, type RunState } from "../../perf/recordedRuns.ts";

const STILL: RunState = {
  mode: "walk",
  walker: { x: 0, z: 0 },
  car: { x: 3, z: 4, speed: 0 },
  own: { respawns: 0 },
  damage: { health: 100 },
  broken: [],
  chase: { phase: "idle" },
  race: {},
  bikes: { moved: [] },
};
const FOLDER = "tests/perf/recorded";

describe("the recorded runs", () => {
  it("are six, and a picture of two steps comes to each key and each still", () => {
    expect(RUNS.map(({ name }) => name)).toEqual([
      "walk",
      "drive",
      "crash",
      "chase",
      "race",
      "bicycle",
    ]);
    for (const { name, steps, events } of RUNS) {
      expect(steps % EVERY, name).toBe(0);
      const times = events.map(({ at }) => at);
      expect(times, name).toEqual(times.toSorted((a, b) => a - b));
      expect(
        times.filter((at) => at % 2 !== 0 || at < 0 || at >= steps),
        name,
      ).toEqual([]);
    }
  });

  it("let go of every key that they hold", () => {
    for (const { name, events } of RUNS) {
      const held = new Set<string>();
      for (const event of events) {
        if (event.do === "down") held.add(event.code);
        if (event.do === "up") expect(held.delete(event.code), `${name}: ${event.code}`).toBe(true);
      }
      expect([...held], name).toEqual([]);
    }
  });

  it("have two stored texts each, with a line for every still", () => {
    const files = RUNS.flatMap(({ name }) => [`${name}-1.tsv`, `${name}-2.tsv`]);
    expect(readdirSync(FOLDER).sort()).toEqual(files.sort());
    for (const { name, steps } of RUNS) {
      for (const per of [1, 2]) {
        const [, ...rows] = readFileSync(`${FOLDER}/${name}-${per}.tsv`, "utf8")
          .trimEnd()
          .split("\n");
        expect(
          rows.map((row) => Number(row.split("\t")[0])),
          `${name}-${per}`,
        ).toEqual(Array.from({ length: steps / EVERY + 1 }, (_, i) => i * EVERY));
      }
    }
  });
});

describe("a run that no longer does what it says", () => {
  const car = (x: number, speed = 0) => ({ ...STILL, car: { x, z: 4, speed } });
  const wreck = { ...STILL, own: { respawns: 1 }, broken: [1, 2, 3, 4] };
  /** Before the repair at the step 840, after it at 1080. */
  const repaired = (health: number, then: number, end: RunState) =>
    Array.from({ length: 20 }, (_, i) => ({
      ...(i < 19 ? STILL : end),
      damage: { health: i < 18 ? health : then },
    }));
  const caught = { ...STILL, mode: "car", chase: { phase: "caught" } };
  const rides = { ...STILL, bikes: { riding: 3, moved: [] } };
  const left = { ...STILL, bikes: { moved: [3] } };
  const cases: Readonly<Record<string, { yes: RunState[]; no: Record<string, RunState[]> }>> = {
    walk: {
      yes: [car(50), car(30), car(9)],
      no: { "the car stays": [car(3), car(3)], "the car stops far away": [car(50), car(30)] },
    },
    drive: {
      yes: [car(0, 17), car(0, -2)],
      no: { "too slow": [car(0, 16), car(0, -2)], "no reverse": [car(0, 17), car(0, -1)] },
    },
    crash: {
      yes: repaired(80, 100, wreck),
      no: {
        "no damage": repaired(100, 100, wreck),
        "no repair": repaired(80, 99, wreck),
        "no new car": repaired(80, 100, { ...wreck, own: { respawns: 0 } }),
        "nothing broken": repaired(80, 100, { ...wreck, broken: [] }),
      },
    },
    chase: {
      yes: [caught, STILL],
      no: { "never caught": [STILL, STILL], "still held": [STILL, caught] },
    },
    race: {
      yes: [STILL, { ...STILL, race: { result: {} } }, STILL],
      no: { "no finish": [STILL] },
    },
    bicycle: {
      yes: [STILL, rides, left],
      no: {
        "never on it": [STILL, left],
        "still on it": [STILL, { ...rides, bikes: { riding: 3, moved: [3] } }],
        "nothing left behind": [rides, STILL],
      },
    },
  };

  it.each(RUNS)("is noticed: $name", ({ name, did }) => {
    const { yes, no } = cases[name] ?? { yes: [], no: {} };
    expect(did(yes)).toBe(true);
    for (const [why, states] of Object.entries(no)) expect(did(states), why).toBe(false);
    expect(did([])).toBe(false);
  });
});
