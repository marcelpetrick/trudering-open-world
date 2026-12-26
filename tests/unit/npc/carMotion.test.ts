// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-077: wheels, springs, brake lamps and indicators of the traffic cars.
import { describe, expect, it } from "vitest";
import { CAR_DESIGNS } from "../../../src/cars/carDesigns";
import { bendOf, createCarMotion, signalOf } from "../../../src/npc/carMotion";
import type { Lane } from "../../../src/npc/graph";
import type { TrafficCar } from "../../../src/npc/traffic";
import { graphOf, lane } from "./fixtures";

type Points = [number, number][];
const [NORTH, LEFT, RIGHT, AHEAD, ACROSS] = [0, 1, 2, 3, 4];
/** A road to the north (-z), 100 m long, then turn links to the left (-x), to the right, ahead. */
const { lanes } = graphOf([
  lane(
    [
      [0, 0],
      [0, -100],
    ] as Points,
    50,
    [LEFT, RIGHT, AHEAD],
    { to: 0 },
  ),
  lane(
    [
      [0, -100],
      [0, -105],
      [-3, -110],
      [-8, -110],
    ] as Points,
    30,
    [ACROSS],
    { j: 0 },
  ),
  lane(
    [
      [0, -100],
      [0, -105],
      [3, -110],
      [8, -110],
    ] as Points,
    30,
    [ACROSS],
    { j: 0 },
  ),
  lane(
    [
      [0, -100],
      [0, -105],
      [0, -110],
    ] as Points,
    30,
    [ACROSS],
    { j: 0 },
  ),
  lane(
    [
      [0, -110],
      [0, -200],
    ] as Points,
    50,
    [],
    { to: 0 },
  ),
]);

const car = (change: Partial<TrafficCar> = {}): TrafficCar => ({
  ...{ id: 1, lane: NORTH, s: 90, speed: 10, route: [LEFT], variant: 0, paint: 0 },
  ...{ waited: 0, stalled: 0, stood: 0, state: "drive", shift: 0, drift: 0 },
  ...{ blocked: 0, honking: 0 },
  ...change,
});

describe("REQ-077 indicators", () => {
  it("tell a left turn from a right turn by the bend of the turn link", () => {
    expect(bendOf(lanes[LEFT] as Lane)).toBeCloseTo(Math.PI / 2, 6);
    expect(bendOf(lanes[RIGHT] as Lane)).toBeCloseTo(-Math.PI / 2, 6);
    // Asked again, the same.
    expect(bendOf(lanes[LEFT] as Lane)).toBeCloseTo(Math.PI / 2, 6);
    expect(bendOf(lanes[AHEAD] as Lane)).toBeCloseTo(0, 9);
  });

  it.each([
    ["before a left turn", {}, 1],
    ["before a right turn", { route: [RIGHT] }, -1],
    ["not when the road goes on ahead", { route: [AHEAD] }, 0],
    ["not far from the junction", { s: 64.9 }, 0],
    ["from 35 m before the junction on", { s: 65.1 }, 1],
    ["in the turn itself", { lane: LEFT, s: 3, route: [ACROSS] }, 1],
    ["not where the road ends", { route: [] }, 0],
    ["not when the next lane is no turn", { route: [ACROSS] }, 0],
    ["on the way round something, to the left", { s: 10, drift: 0.5 }, 1],
    ["and back to the right", { s: 10, drift: -0.5 }, -1],
    ["not while it drifts a little", { s: 10, drift: 0.2 }, 0],
  ] as const)("%s", (_, change, side) => {
    expect(signalOf(car(change as Partial<TrafficCar>), lanes)).toBe(side);
  });
});

describe("REQ-077 motion of the cars", () => {
  /** Drives with these speeds and headings, one step of 0.1 s each, and gives the last pose. */
  function drive(steps: readonly (readonly [speed: number, heading: number])[], change = {}) {
    const motion = createCarMotion(lanes);
    for (const [speed, heading] of steps)
      motion.step(0.1, [car({ route: [AHEAD], ...change, speed })], [{ heading }]);
    const pose = motion.of(1);
    if (!pose) throw new Error("The car has no pose.");
    return pose;
  }
  const times = (count: number, step: (i: number) => [number, number]) =>
    Array.from({ length: count }, (_, i) => step(i));

  it("turns the wheels by the way that the car goes", () => {
    const wheel = CAR_DESIGNS[0]?.wheel ?? 0;
    expect(drive(times(3, () => [2, 0])).turn).toBeCloseTo(0.6 / wheel, 6);
    const long = drive(times(100, () => [10, 0])).turn;
    expect(long).toBeCloseTo((100 / wheel) % (2 * Math.PI), 6);
  });

  it("steers into a bend and leans out of it, the other way round to the other side", () => {
    // 10 m/s and 0.5 rad/s to the left, over the change of sign of the angle too.
    for (const start of [0, Math.PI - 0.5]) {
      const left = drive(times(30, (i) => [10, start + 0.05 * i]));
      const right = drive(times(30, (i) => [10, -start - 0.05 * i]));
      expect(left.steer).toBeGreaterThan(0.08);
      expect(left.steer).toBeLessThan(0.2);
      expect(left.roll).toBeGreaterThan(0.04);
      expect(right.steer).toBeCloseTo(-left.steer, 9);
      expect(right.roll).toBeCloseTo(-left.roll, 9);
    }
    // However fast it turns, there is a limit.
    const wild = drive(times(60, (i) => [10, 2 * i]));
    expect(Math.abs(wild.steer)).toBeLessThanOrEqual(0.6);
    expect(Math.abs(wild.roll)).toBeLessThanOrEqual(0.06);
  });

  it("dips when it brakes, rises when it speeds up, and is level at an even speed", () => {
    expect(drive(times(10, (i) => [14 - 0.4 * i, 0])).pitch).toBeGreaterThan(0.015);
    expect(drive(times(10, (i) => [5 + 0.3 * i, 0])).pitch).toBeLessThan(-0.01);
    expect(drive(times(10, () => [10, 0])).pitch).toBeCloseTo(0, 12);
  });

  it("lights the brake lamps while it brakes and while it stands", () => {
    const braking = times(10, (i) => [14 - 0.3 * i, 0]);
    expect(drive(braking).brake).toBe(1);
    expect(drive(times(10, () => [10, 0])).brake).toBe(0);
    expect(drive(times(10, () => [0.1, 0])).brake).toBe(1);
    // Slowing down gently does not light them, but keeps them on.
    const gently = (from: number) => times(20, (i) => [from - 0.05 * i, 0] as [number, number]);
    expect(drive(gently(14)).brake).toBe(0);
    expect(drive([...braking, ...gently(11.3)]).brake).toBe(1);
    expect(drive([...braking, ...times(20, () => [11.3, 0])]).brake).toBe(0);
  });

  it("blinks on the side of the turn only", () => {
    const seen = (route: number[]) => {
      const poses = Array.from({ length: 20 }, (_, i) =>
        drive(
          times(i + 1, () => [5, 0]),
          { route },
        ),
      );
      return [poses.map(({ left }) => left), poses.map(({ right }) => right)] as const;
    };
    const [left, none] = seen([LEFT]);
    expect(new Set(left)).toEqual(new Set([0, 1]));
    expect(new Set(none)).toEqual(new Set([0]));
    const [other, right] = seen([RIGHT]);
    expect(new Set(right)).toEqual(new Set([0, 1]));
    expect(new Set(other)).toEqual(new Set([0]));
  });

  it("lights the headlights while the driver flashes them (REQ-078)", () => {
    const motion = createCarMotion(lanes);
    const seen = [0, 1, 0].map((flash) => {
      motion.step(0.1, [car({ flash })], [{ heading: 0 }]);
      return motion.of(1)?.driver;
    });
    expect(seen).toEqual([1, 2, 1]);
  });

  it("forgets a car that has gone, and does nothing in a step without time", () => {
    const motion = createCarMotion(lanes);
    motion.step(0, [car()], [{ heading: 0 }]);
    expect(motion.of(1)).toBeUndefined();
    motion.step(0.1, [car(), car({ id: 2 })], [{ heading: 0 }, { heading: 1 }]);
    expect(motion.size).toBe(2);
    expect(motion.of(2)).toMatchObject({ driver: 1, steer: 0 });
    motion.step(0.1, [car({ id: 2 })], [{ heading: 1 }]);
    expect([motion.size, motion.of(1)]).toEqual([1, undefined]);
    expect(motion.of(2)).toBeDefined();
  });
});
