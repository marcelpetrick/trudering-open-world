// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-070: when the crows are there, and when E throws peanuts.
import { describe, expect, it, vi } from "vitest";
import { createFigurePose } from "../../../src/character/pose";
import type { Call } from "../../../src/crows/flock";
import type { Hand } from "../../../src/crows/peanuts";
import { readPitches } from "../../../src/crows/pitches";
import type { Neighbours } from "../../../src/crows/scares";
import { THROW } from "../../../src/crows/throw";
import { createYard, CROW_RANGE, pitchDistance } from "../../../src/crows/yard";

const DT = 1 / 60;
const PITCHES = readPitches([
  [45, 0, Math.PI, 7.32],
  [-45, 0, 0, 7.32],
]);
/** The edge of the pitch along x. */
const EDGE = 45;
const NEAR = { x: EDGE + CROW_RANGE - 0.1, z: 0 };
const FAR = { x: EDGE + CROW_RANGE + 0.1, z: 0 };
const HERE = { x: 0, z: 0 };
const FIGURE: Hand = { x: 0, y: 100, z: 0, heading: 0 };
const AROUND = {} as Neighbours;
const settled = () => new Promise((done) => setTimeout(done));

function setup(load?: () => Promise<unknown>) {
  const log: string[] = [];
  const hands: Hand[] = [];
  const call: Call = { kind: "call", x: 0, y: 1, z: 0 };
  const crows = {
    group: { visible: true },
    step: (dt: number, around: Neighbours) => {
      expect([dt, around]).toEqual([DT, AROUND]);
      log.push("step");
    },
    feed: (hand: Hand) => void hands.push(hand),
    show: (lead: number) => void log.push(`show ${lead}`),
    takeCalls: () => [call],
  };
  const loads = vi.fn(async () => {
    await load?.();
    return crows;
  });
  const warn = vi.fn();
  const free = vi.fn();
  const yard = createYard({ pitches: PITCHES, load: loads, warn, free });
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) yard.step(DT, FIGURE, AROUND);
  };
  return { yard, loads, warn, free, crows, log, hands, run, call };
}
async function atTheCrows(...args: Parameters<typeof setup>) {
  const all = setup(...args);
  all.yard.look([HERE], HERE);
  await settled();
  all.yard.look([HERE], HERE);
  return all;
}

describe("the way to the sports ground (REQ-070)", () => {
  it("is measured to the edge of the nearest pitch", () => {
    expect(pitchDistance(PITCHES, HERE)).toBe(0);
    expect(pitchDistance(PITCHES, { x: 145, z: 0 })).toBeCloseTo(100, 9);
    expect(pitchDistance(PITCHES, { x: 0, z: -100 })).toBeCloseTo(100 - 45 * 0.65, 9);
    expect(pitchDistance(PITCHES, { x: -48, z: 45 * 0.65 + 4 })).toBeCloseTo(5, 9);
    expect(pitchDistance([], HERE)).toBe(Infinity);
  });

  it("is that of the player who is nearer (REQ-104)", async () => {
    const { yard } = await atTheCrows();
    for (const from of [
      [FAR, NEAR],
      [NEAR, FAR],
    ]) {
      yard.look(from, undefined);
      expect(yard.distance).toBeCloseTo(CROW_RANGE - 0.1, 9);
    }
  });

  it("loads the crows once, within 250 m, and shows and moves them only there", async () => {
    const { yard, loads, crows, log, run, call } = setup();
    yard.look([FAR], undefined);
    expect(loads).not.toHaveBeenCalled();
    expect([yard.distance, yard.crows]).toEqual([undefined, undefined]);
    yard.look([NEAR], undefined);
    // They are still on their way.
    run(DT);
    yard.show(0);
    expect(yard.takeCalls()).toEqual([]);
    expect(yard.distance).toBeUndefined();
    await settled();
    yard.look([NEAR], undefined);
    expect(yard.crows).toBe(crows);
    expect(yard.distance).toBeCloseTo(CROW_RANGE - 0.1, 9);
    run(DT);
    yard.show(0.01);
    expect(log).toEqual(["step", "show 0.01"]);
    expect(yard.takeCalls()).toEqual([call]);

    yard.look([FAR], undefined);
    expect(crows.group.visible).toBe(false);
    expect(yard.distance).toBeUndefined();
    run(DT);
    yard.show(0);
    expect(yard.takeCalls()).toEqual([]);
    expect(log).toHaveLength(2);
    yard.look([NEAR], undefined);
    expect(crows.group.visible).toBe(true);
    expect(loads).toHaveBeenCalledTimes(1);
  });

  it("loads one flock when the player leaves and comes back before it is there", async () => {
    let arrive: () => void = () => undefined;
    const { yard, loads, crows } = setup(() => new Promise<void>((done) => (arrive = done)));
    for (const place of [NEAR, FAR, NEAR, FAR]) yard.look([place], undefined);
    expect(loads).toHaveBeenCalledTimes(1);
    arrive();
    await settled();
    yard.look([FAR], undefined);
    expect(crows.group.visible).toBe(false);
    yard.look([NEAR], undefined);
    expect(crows.group.visible).toBe(true);
    expect(loads).toHaveBeenCalledTimes(1);
  });

  it("REQ-080 frees the crows when it closes, also those that are still on their way", async () => {
    const there = await atTheCrows();
    there.yard.close();
    expect(there.free.mock.calls).toEqual([[there.crows]]);
    expect(there.yard.crows).toBeUndefined();

    const early = setup();
    early.yard.look([HERE], HERE);
    early.yard.close();
    expect(early.free).not.toHaveBeenCalled();
    await settled();
    expect(early.free.mock.calls).toEqual([[early.crows]]);
    expect(early.yard.crows).toBeUndefined();
  });

  it("tries again at the next visit when they do not load", async () => {
    let online = false;
    const { yard, loads, warn } = setup(() =>
      online ? Promise.resolve() : Promise.reject(new Error("offline")),
    );
    yard.look([HERE], HERE);
    await settled();
    yard.look([HERE], HERE);
    expect(warn).toHaveBeenCalledExactlyOnceWith(new Error("offline"));
    expect(loads).toHaveBeenCalledTimes(1);
    expect(yard.press(false)).toBe(false);
    online = true;
    yard.look([FAR], undefined);
    yard.look([HERE], HERE);
    await settled();
    expect(yard.crows).toBeDefined();
  });
});

describe("the key E on the sports ground (REQ-070)", () => {
  it("throws one handful when the hand opens, and a second press waits for the first throw", async () => {
    const { yard, hands, run } = await atTheCrows();
    expect(yard.feeds).toBe(true);
    expect(yard.press(false)).toBe(true);
    run(THROW.opens - 0.05);
    expect(hands).toEqual([]);
    expect(yard.press(false)).toBe(true);
    run(0.1);
    expect(hands).toEqual([{ x: -0.2, y: 101.15, z: 0.5, heading: 0 }]);
    expect(yard.throws).toBe(1);
    run(3);
    expect(hands).toHaveLength(1);
    yard.press(false);
    run(3);
    expect(hands).toHaveLength(2);
  });

  it("is not for the crows while an errand waits for it, or beside the ground", async () => {
    const { yard, run, hands } = await atTheCrows();
    expect(yard.press(true)).toBe(false);
    yard.look([NEAR], NEAR);
    expect(yard.feeds).toBe(false);
    expect(yard.press(false)).toBe(false);
    // In the car or in the air.
    yard.look([HERE], undefined);
    expect(yard.feeds).toBe(false);
    expect(yard.press(false)).toBe(false);
    run(2);
    expect(hands).toEqual([]);
  });

  it("moves the arm only while it throws, and stops when the player gets into the car", async () => {
    const { yard, run, hands } = await atTheCrows();
    const gait = createFigurePose();
    expect(yard.pose(gait)).toBe(gait);
    yard.press(false);
    run(0.4);
    const pose = yard.pose(gait);
    expect(pose).not.toBe(gait);
    expect(pose.arms[1].pitch).toBeLessThan(-0.5);
    yard.look([HERE], undefined);
    expect(yard.pose(gait)).toBe(gait);
    run(2);
    expect(hands).toEqual([]);
  });
});
