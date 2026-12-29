// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-099: the course of a race: the countdown, the gates in order and from the right side, the clock.
import { describe, expect, it } from "vitest";
import { STEP } from "../../../src/game/walker";
import { COUNTDOWN, createRun, passing, type RaceEvent } from "../../../src/race/run";
import type { Track } from "../../../src/race/tracks";

const north = Math.PI;
/** Four gates on a square of 100 m; the first one is the start line, driven through towards +z. */
const track: Track = {
  id: "short",
  metres: 400,
  width: 10,
  gates: [
    { x: 0, z: 0, heading: 0 },
    { x: 50, z: 50, heading: Math.PI / 2 },
    { x: 100, z: 0, heading: north },
    { x: 50, z: -50, heading: -Math.PI / 2 },
  ],
};
const at = (x: number, z: number) => ({ x, z });

describe("the way through a gate", () => {
  const gate = { x: 10, z: 20, heading: 0 };
  it.each([
    ["through the middle", at(10, 19), at(10, 21), { how: "through", share: 0.5 }],
    ["on the line itself", at(10, 19), at(10, 20), { how: "through", share: 1 }],
    ["just inside the post", at(15, 19), at(15, 21), { how: "through", share: 0.5 }],
    ["just outside the post", at(15.1, 19), at(15.1, 21), { how: "beside", share: 0.5 }],
    ["far beside it", at(40.1, 19), at(40.1, 21), undefined],
    ["from the other side", at(10, 21), at(10, 19), { how: "back", share: 0.5 }],
    ["from the other side beside it", at(16, 21), at(16, 19), undefined],
    ["before it", at(10, 18), at(10, 19), undefined],
    ["behind it", at(10, 20), at(10, 21), undefined],
  ] as const)("is %s", (_name, from, to, found) => {
    expect(passing(gate, 10, from, to)).toEqual(found);
  });

  it("turns with the gate", () => {
    const east = { x: 0, z: 0, heading: Math.PI / 2 };
    expect(passing(east, 10, at(-1, 4), at(3, 4))).toMatchObject({ how: "through" });
    expect(passing(east, 10, at(-1, 4), at(3, 4))?.share).toBeCloseTo(0.25);
  });
});

/** A race that has begun. */
function started() {
  const run = createRun(track);
  run.step(COUNTDOWN, at(0, -3), at(0, -3));
  return run;
}
const kinds = (events: readonly RaceEvent[]) => events.map(({ kind }) => kind);

describe("the countdown", () => {
  it("says 3, 2, 1 and go, one second each, and holds the car until go", () => {
    const run = createRun(track);
    const heard: [number, RaceEvent][] = [];
    for (let step = 1; step <= COUNTDOWN; step++) {
      expect(run.holds).toBe(true);
      for (const event of run.step(1, at(0, -3), at(0, -3))) heard.push([step, event]);
    }
    expect(COUNTDOWN * STEP).toBeCloseTo(3);
    expect(heard).toEqual([
      [1, { kind: "count", left: 3 }],
      [61, { kind: "count", left: 2 }],
      [121, { kind: "count", left: 1 }],
      [180, { kind: "go" }],
    ]);
    expect([run.holds, run.seconds, run.next]).toEqual([false, 0, 1]);
  });

  it("says only the last number of a late picture, and the clock begins with go", () => {
    const run = createRun(track);
    expect(run.step(100, at(0, -3), at(0, -3))).toEqual([{ kind: "count", left: 2 }]);
    expect(run.seconds).toBe(0);
    // Nothing counts before go, and what is left of the picture is no time of the race.
    expect(run.step(100, at(49, 50), at(51, 50))).toEqual([{ kind: "go" }]);
    expect([run.seconds, run.next]).toEqual([0, 1]);
  });
});

describe("the gates", () => {
  it("count in order, up to the start line", () => {
    const run = started();
    // The start line at the beginning is no gate.
    expect(run.step(1, at(0, -0.5), at(0, 0.5))).toEqual([]);
    expect(run.step(1, at(49.5, 50), at(50.5, 50))).toEqual([{ kind: "gate", gate: 1 }]);
    expect(run.next).toBe(2);
    expect(run.step(1, at(100, 0.5), at(100, -0.5))).toEqual([{ kind: "gate", gate: 2 }]);
    expect(run.step(1, at(50.5, -50), at(49.5, -50))).toEqual([{ kind: "gate", gate: 3 }]);
    expect(run.next).toBe(4);
    // Five steps: four before and half of the last two; the result is rounded to tenths.
    expect(run.step(2, at(0, -0.5), at(0, 0.5))).toEqual([{ kind: "finish", seconds: 0.1 }]);
    expect(run.done).toBe(true);
    expect(run.step(1, at(49.5, 50), at(50.5, 50))).toEqual([]);
  });

  it("count one after the other in one late picture", () => {
    const row: Track = {
      ...track,
      gates: [0, 10, 20, 30].map((z) => ({ x: 0, z, heading: 0 })),
    };
    const run = createRun(row);
    run.step(COUNTDOWN, at(0, -3), at(0, -3));
    expect(run.step(20, at(0, 5), at(0, 25))).toEqual([
      { kind: "gate", gate: 1 },
      { kind: "gate", gate: 2 },
    ]);
  });

  it("do not count from the other side, and the player reads why", () => {
    const run = started();
    expect(run.step(1, at(50.5, 50), at(49.5, 50))).toEqual([{ kind: "back", gate: 1 }]);
    expect(run.next).toBe(1);
  });

  it("are missed beside the posts, or with one of the next two", () => {
    const run = started();
    expect(run.step(1, at(49.5, 60), at(50.5, 60))).toEqual([{ kind: "missed", gate: 1 }]);
    expect(run.step(1, at(100, 0.5), at(100, -0.5))).toEqual([{ kind: "missed", gate: 1 }]);
    expect(run.step(1, at(50.5, -50), at(49.5, -50))).toEqual([{ kind: "missed", gate: 1 }]);
    // Beside a later gate, or through it from behind: that says nothing.
    expect(run.step(1, at(110, 0.5), at(110, -0.5))).toEqual([]);
    expect(run.step(1, at(100, -0.5), at(100, 0.5))).toEqual([]);
    expect(run.next).toBe(1);
    // It counts when the player comes back.
    expect(kinds(run.step(1, at(49.5, 50), at(50.5, 50)))).toEqual(["gate"]);
  });

  it("do not count for a jump to another place", () => {
    const run = started();
    expect(run.step(1, at(0, 50), at(60, 50))).toEqual([]);
    expect(run.next).toBe(1);
  });
});

it("measures in fixed steps, to a tenth of a second", () => {
  const run = started();
  run.step(90, at(0, 0), at(0, 1));
  expect(run.seconds).toBeCloseTo(1.5);
});
