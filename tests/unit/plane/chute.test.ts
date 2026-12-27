// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-071: leaving the airplane on foot, beside it on the ground or with a parachute from the air.
import { describe, expect, it } from "vitest";
import { STEP } from "../../../src/game/walker";
import {
  BESIDE,
  exitPlane,
  GROUND_EXIT_HEIGHT,
  LONGEST_STEPS,
  SINK,
  STEER,
  steerChute,
  stepChute,
  type Chute,
  type ChuteInput,
  type ChuteWorld,
  type GlideWorld,
} from "../../../src/plane/chute";

/** Flat ground with houses as solid blocks from x0 to x1, z from -5 to 5, and their height. */
function worldOf(
  houses: readonly (readonly [number, number, number])[] = [],
  taken: (x: number, z: number) => boolean = () => false,
): ChuteWorld {
  const inside = (x: number, z: number, margin: number) =>
    houses.filter(([x0, x1]) => x > x0 - margin && x < x1 + margin && Math.abs(z) < 5 + margin);
  return {
    groundAt: () => 10,
    canStand: (x, z) => x < 100 && inside(x, z, 0.3).length === 0 && !taken(x, z),
    touches: (x, y, z, radius) =>
      inside(x, z, radius).some(([, , height]) => y - radius < 10 + height),
  };
}

const still = { x: 0, z: 0 };
const east = { x: 1, z: 0 };

/** Steps until the figure stands, and every place it passed. */
function glide(chute: Chute, world: ChuteWorld, wish = still) {
  const path = [chute];
  for (let step = 0; step <= LONGEST_STEPS; step++) {
    const next = stepChute(path.at(-1) as Chute, wish, world);
    path.push(next.chute);
    if (next.landed) return { path, landed: next.chute };
  }
  throw new Error("never landed");
}

const jump = (x: number, height: number, world: ChuteWorld) => {
  const exit = exitPlane({ x, y: 10 + height, z: 0, heading: 1 }, world);
  if (!exit.chute) throw new Error("no parachute");
  return exit.chute;
};

describe("leaving the airplane on the ground", () => {
  it("steps out beside it on a free spot", () => {
    const { spot, chute } = exitPlane(
      { x: 3, y: 10 + GROUND_EXIT_HEIGHT, z: 4, heading: 1 },
      worldOf(),
    );
    expect(chute).toBeUndefined();
    const away = Math.hypot((spot?.x ?? 0) - 3, (spot?.z ?? 0) - 4);
    expect(away).toBeGreaterThanOrEqual(BESIDE);
    expect(away).toBeLessThanOrEqual(2);
  });

  it("never steps into a house or something that stands there", () => {
    const world = worldOf([[0, 10, 6]], (x) => x >= 10 && x < 14);
    const { spot } = exitPlane({ x: 9, y: 12, z: 0, heading: 0 }, world);
    expect(world.canStand(spot?.x ?? 0, spot?.z ?? 0)).toBe(true);
  });

  it("gives no spot when nothing is free", () => {
    const world = worldOf([], () => true);
    expect(exitPlane({ x: 0, y: 11, z: 0, heading: 0 }, world)).toEqual({ spot: undefined });
  });

  it("opens the parachute just above that height, where the airplane is", () => {
    const y = 10 + GROUND_EXIT_HEIGHT + 0.01;
    expect(exitPlane({ x: 3, y, z: 4, heading: 1 }, worldOf())).toEqual({
      chute: { x: 3, y, z: 4, heading: 1, lean: 0, steps: 0, target: undefined },
    });
  });
});

describe("the parachute", () => {
  it("sinks straight down and stands on the ground", () => {
    const world = worldOf();
    const { landed, path } = glide(jump(0, 20, world), world);
    expect([landed.x, landed.y, landed.z]).toEqual([0, 10, 0]);
    // One step more than the division gives, from rounding.
    expect(path.length - 1).toBe(Math.ceil(20 / (SINK * STEP)) + 1);
    expect((path[0] as Chute).y - (path[1] as Chute).y).toBeCloseTo(SINK * STEP, 9);
  });

  it("steers a little, and faces where it goes", () => {
    const world = worldOf();
    const { chute } = stepChute(jump(0, 20, world), east, world);
    expect(chute.x).toBeCloseTo(STEER * STEP, 9);
    expect(chute.heading).toBeCloseTo(Math.PI / 2, 9);
  });

  it("cannot be steered over a house, and keeps sinking beside it", () => {
    const world = worldOf([[1, 9, 6]]);
    const { landed } = glide(jump(0, 20, world), world, east);
    expect(landed.x).toBeLessThan(0.7);
    expect(landed.y).toBe(10);
  });

  it("drifts off a roof by itself and never passes through the house", () => {
    const world = worldOf([[-4, 4, 6]]);
    const { landed, path } = glide(jump(1, 12, world), world);
    expect(world.canStand(landed.x, landed.z)).toBe(true);
    for (const { x, y, z } of path) expect(world.touches(x, y + 1, z, 0.4)).toBe(false);
  });

  it("floats up over a higher house on the way to the free spot", () => {
    // Over a low house with a tower to its east; the nearest free spot is beyond the tower.
    const world = worldOf(
      [
        [-20, 2, 3],
        [2, 4, 9],
      ],
      (x) => x < -20 || Math.abs(x) > 40,
    );
    const { landed, path } = glide(jump(1, 6, world), world);
    expect(landed.x).toBeGreaterThan(4);
    expect(Math.max(...path.map(({ y }) => y))).toBeGreaterThan(18);
    for (const { x, y, z } of path) expect(world.touches(x, y + 1, z, 0.4)).toBe(false);
  });

  it("holds still when the way is closed sideways and above", () => {
    const world: ChuteWorld = { ...worldOf(), touches: (x) => x > 4 };
    const chute = jump(5, 20, world);
    const next = stepChute(chute, still, world).chute;
    expect([next.x, next.y, next.z]).toEqual([5, 30, 0]);
    expect(next.target).toBeDefined();
  });

  it("looks for another spot when somebody walks under it", () => {
    let someone = false;
    const world = worldOf([[-3, 3, 4]], (x, z) => someone && Math.hypot(x - 4, z) < 3);
    let chute = jump(0, 30, world);
    chute = stepChute(chute, still, world).chute;
    const first = chute.target;
    someone = true;
    chute = stepChute(chute, still, world).chute;
    expect(first).toBeDefined();
    expect(chute.target).not.toEqual(first);
  });

  it("waits where it is while no spot is free, and ends after the longest time", () => {
    const world = worldOf([], () => true);
    const chute = jump(5, 20, world);
    expect(stepChute(chute, still, world).chute).toEqual({ ...chute, steps: 1 });
    const { landed, path } = glide(chute, world);
    expect(path.length - 1).toBe(LONGEST_STEPS);
    expect([landed.x, landed.y, landed.z]).toEqual([5, 10, 0]);
  });

  it("ends where it is when nothing in reach is free after the longest time", () => {
    const world = worldOf();
    const chute = { ...jump(5, 20, world), steps: LONGEST_STEPS - 1 };
    const { landed } = glide(
      chute,
      worldOf([], () => true),
    );
    expect([landed.x, landed.y, landed.z]).toEqual([5, 10, 0]);
  });

  it("ends on the nearest free spot after the longest time", () => {
    // A crown over everything: the figure can neither sink nor move.
    const open = worldOf();
    const world: ChuteWorld = { ...open, touches: () => true };
    const { landed } = glide({ ...jump(5, 20, open), steps: LONGEST_STEPS - 1 }, world);
    expect([landed.x, landed.y, landed.z]).toEqual([5, 10, 0]);
  });
});

/** The same blocks as worldOf, with the tops of the houses up to 3 m beside them. */
function airOf(
  houses: readonly (readonly [number, number, number])[] = [],
  taken?: (x: number, z: number) => boolean,
  inside: (x: number, z: number) => boolean = () => true,
): GlideWorld {
  const world = worldOf(houses, taken);
  return {
    ...world,
    canStand: (x, z) => inside(x, z) && world.canStand(x, z),
    inside,
    topAt: (x, z) =>
      Math.max(
        -Infinity,
        ...houses
          .filter(([x0, x1]) => x > x0 - 3 && x < x1 + 3 && Math.abs(z) < 8)
          .map(([, , height]) => 10 + height),
      ),
  };
}

const neutral: ChuteInput = { strafe: 0, forward: 0, yaw: 0 };
const left = { ...neutral, strafe: -1 };
const right = { ...neutral, strafe: 1 };

/** A jump at (x, 0) with the nose along +z, down to the ground; every place on the way. */
function descend(x: number, height: number, world: GlideWorld, input = neutral, heading = 0) {
  const path: Chute[] = [{ ...jump(x, height, world), heading }];
  for (let step = 0; step < LONGEST_STEPS; step++) {
    const next = steerChute(path.at(-1) as Chute, input, world);
    path.push(next.chute);
    if (next.landed) return { path, landed: next.chute };
  }
  throw new Error("never landed");
}

/** It never rises, never touches a house, and stands on a free place in the end. */
function expectSafe({ path, landed }: ReturnType<typeof descend>, world: GlideWorld) {
  path.forEach(({ x, y, z }, i) => {
    expect(world.touches(x, y + 1, z, 0.4), `step ${i}`).toBe(false);
    if (i > 0) expect(y, `step ${i}`).toBeLessThanOrEqual((path[i - 1] as Chute).y);
  });
  expect(world.canStand(landed.x, landed.z)).toBe(true);
  expect(landed.y).toBe(10);
}

describe("REQ-071 CR-15 the steered parachute", () => {
  // Height, then to the side and ahead for a held A. Ahead without a key is the last number.
  it.each([
    [12, 5.2, 4.8, 7.5],
    [30, 15, 10.4, 18.7],
    [60, 31.2, 19.8, 37.5],
  ])("lands at three places from %d m: ahead, to the left and to the right", (...row) => {
    const [height, side, ahead, straight] = row;
    const world = airOf();
    const places = [neutral, left, right].map((input) => descend(0, height, world, input).landed);
    const near = (at: Chute | undefined, x: number, z: number) => {
      expect(Math.abs((at?.x ?? NaN) - x)).toBeLessThan(0.3);
      expect(Math.abs((at?.z ?? NaN) - z)).toBeLessThan(0.3);
    };
    // Heading 0 is south, so the left is +x.
    near(places[0], 0, straight);
    near(places[1], side, ahead);
    near(places[2], -side, ahead);
  });

  it("sinks by the same 4 m/s in every step of a turn", () => {
    const { path } = descend(0, 60, airOf(), left);
    const falls = path.slice(1, -2).map(({ y }, i) => (path[i] as Chute).y - y);
    expect(Math.min(...falls)).toBeCloseTo(SINK * STEP, 9);
    expect(Math.max(...falls)).toBeCloseTo(SINK * STEP, 9);
  });

  it("turns gently, 60° at the most, and half a stick turns half as far", () => {
    const { path, landed } = descend(0, 60, airOf(), left);
    const turns = path.slice(1).map(({ heading }, i) => heading - (path[i] as Chute).heading);
    expect(Math.max(...turns)).toBeCloseTo(0.8 * STEP, 9);
    expect(landed.heading).toBeCloseTo(Math.PI / 3, 9);
    const half = descend(0, 60, airOf(), { ...neutral, strafe: 0.5 }).landed;
    expect(half.heading).toBeCloseTo(-Math.PI / 6, 9);
    // Two keys and the stick do not add up.
    expect(descend(0, 60, airOf(), { ...neutral, strafe: 2 }).landed.heading).toBeCloseTo(
      -Math.PI / 3,
      9,
    );
  });

  it("follows the view the short way round", () => {
    const { chute } = steerChute({ ...jump(0, 30, airOf()), heading: 3 }, neutral, airOf());
    expect(chute.heading).toBeCloseTo(3 - 0.8 * STEP, 9);
    const over = steerChute({ ...chute, heading: 3 }, { ...neutral, yaw: -3 }, airOf()).chute;
    expect(over.heading).toBeCloseTo(3 + 0.8 * STEP, 9);
  });

  it("glides 3.5 m/s with W and 0.5 m/s with S", () => {
    const pace = (forward: number) =>
      steerChute({ ...jump(0, 30, airOf()), heading: 0 }, { ...neutral, forward }, airOf()).chute
        .z / STEP;
    expect([pace(1), pace(0), pace(-1), pace(-9)].map((v) => Number(v.toFixed(6)))).toEqual([
      3.5, 2.5, 0.5, 0.5,
    ]);
  });

  it("leans into the turn, and hangs straight again when the turn is over", () => {
    for (const [input, sign] of [
      [left, -1],
      [right, 1],
    ] as const) {
      const { path } = descend(0, 60, airOf(), input);
      const most = Math.max(...path.map(({ lean }) => sign * lean));
      expect(most).toBeGreaterThan(0.19);
      expect(most).toBeLessThanOrEqual(0.2);
      expect(Math.min(...path.map(({ lean }) => sign * lean))).toBeGreaterThanOrEqual(0);
      expect(path.at(-1)?.lean).toBeCloseTo(0, 6);
    }
  });

  it("glides on freely more than 8 m above a roof, and drifts off below that", () => {
    const world = airOf([[-4, 4, 6]]);
    // With S it stays over the house: it glides 3.3 m until it is 8 m above the roof.
    const trip = descend(1, 40, world, { ...neutral, forward: -1 });
    const drifts = trip.path.filter(({ target }) => target);
    // 14 m above the ground are 8 m above the roof.
    expect(drifts.length).toBeGreaterThan(0);
    expect(Math.max(...drifts.map(({ y }) => y))).toBeLessThanOrEqual(24);
    expect(Math.max(...drifts.map(({ y }) => y))).toBeGreaterThan(23.8);
    expectSafe(trip, world);
  });

  it("sinks slower while it drifts, and stays 1 m above the roof", () => {
    const world = airOf([[-30, 30, 6]], (_x, z) => Math.abs(z) < 25);
    const { path } = descend(0, 12, world);
    const over = path.filter(({ target, z }) => target && Math.abs(z) < 5);
    const falls = over.slice(1).map(({ y }, i) => (over[i] as Chute).y - y);
    expect(Math.max(...falls)).toBeLessThanOrEqual(STEP + 1e-9);
    expect(Math.min(...falls)).toBeGreaterThan(0);
    expect(Math.min(...over.map(({ y }) => y))).toBeGreaterThan(17);
    // From 0.5 m above the roof there is nothing left to sink.
    const low = { ...jump(0, 6.5, world), heading: 0 };
    expect(steerChute(low, neutral, world).chute.y).toBe(16.5);
  });

  it("never rises at a tower: it takes a place with a free way", () => {
    // The nearest free place lies behind the tower in the east, the next one 12 m to the west.
    const world = airOf(
      [
        [-11, 2, 3],
        [2, 4, 9],
      ],
      (x, z) => Math.abs(z) > 5 && x < 40 && x > -40,
    );
    const trip = descend(1, 6, world);
    expectSafe(trip, world);
    expect(trip.landed.x).toBeLessThan(-11);
    expect(trip.path.length).toBeLessThan(6 / STEP);
  });

  it("does not glide into the house beside it, and comes down along its wall", () => {
    const world = airOf([[1, 9, 30]]);
    const trip = descend(0, 25, world, { ...neutral, yaw: Math.PI / 2 }, Math.PI / 2);
    expectSafe(trip, world);
    expect(trip.landed.x).toBeGreaterThan(0.4);
    expect(trip.landed.x).toBeLessThanOrEqual(0.5);
    expect(Math.abs(trip.path.length - 1 - 25 / (SINK * STEP))).toBeLessThanOrEqual(1);
  });

  it("lands beside somebody who stands below, with the ground alone under it", () => {
    const world = airOf([], (x, z) => Math.hypot(x, z) < 2);
    const trip = descend(0, 10, world, { ...neutral, forward: -1 });
    expectSafe(trip, world);
    expect(trip.path.some(({ target }) => target)).toBe(true);
  });

  it("does not step up onto higher ground beside it", () => {
    const flat = airOf();
    const world = { ...flat, groundAt: (_x: number, z: number) => (z > 0.01 ? 10.5 : 10) };
    const { chute, landed } = steerChute({ ...jump(0, 4, flat), y: 10.05 }, neutral, world);
    expect([chute.z, chute.y, landed]).toEqual([0, 10, true]);
  });

  it("stays inside the area, and sinks straight at its edge", () => {
    const world = airOf([], undefined, (_x, z) => z < 5);
    const trip = descend(0, 60, world);
    expectSafe(trip, world);
    expect(Math.max(...trip.path.map(({ z }) => z))).toBeLessThan(5);
    expect(trip.landed.z).toBeGreaterThan(4.9);
  });

  it("does not take a short cut outside the area, but gets back in from there", () => {
    // Free places at z > 8 only; the straight way there leaves the area between 4 and 6.
    const gap = airOf(
      [[-30, 30, 3]],
      (_x, z) => z < 8,
      (_x, z) => z < 4 || z > 6,
    );
    const above = { ...jump(0, 8, gap), heading: 0 };
    expect(steerChute(above, neutral, gap).chute.target).toBeUndefined();
    const outside = steerChute({ ...above, z: 5 }, neutral, gap).chute;
    expect(outside.target?.z).toBeGreaterThanOrEqual(8);
  });

  it("looks for another place when somebody walks onto it, and when the way is shut", () => {
    let shut: (x: number, y: number) => boolean = () => false;
    let someone = false;
    const base = airOf([[-3, 3, 4]], (x, z) => someone && Math.hypot(x - 3.7, z) < 2);
    const world: GlideWorld = {
      ...base,
      touches: (x, y, z, r) => shut(x, y) || base.touches(x, y, z, r),
    };
    const first = steerChute({ ...jump(0, 8, world), heading: 0 }, neutral, world).chute;
    expect(first.target).toBeDefined();
    someone = true;
    const second = steerChute(first, neutral, world).chute;
    expect(second.target).toBeDefined();
    expect(second.target).not.toEqual(first.target);
    // A wall closes the way at this height. One step higher it is free, but it never rises.
    shut = (_x, y) => y < second.y + 1.02;
    const third = steerChute(second, neutral, world).chute;
    expect([third.x, third.y, third.z]).toEqual([second.x, second.y, second.z]);
    expect(third.target).toBeUndefined();
  });

  it("looks again when it finds the place closed after all", () => {
    // The house over the target is known only when the figure is there, at 1 m above the roofs.
    const base = airOf([[-3, 3, 4]]);
    const world: GlideWorld = { ...base, topAt: () => 14, touches: (x, y) => x > 3.5 && y > 11 };
    const there = { ...jump(4, 5, world), heading: 0, target: { x: 4, z: 0 } };
    const next = steerChute(there, neutral, world).chute;
    expect(next.y).toBe(15);
    expect(next.target).not.toEqual(there.target);
  });

  it("keeps its height where only the lower way is shut", () => {
    const base = airOf([[-3, 3, 4]]);
    const start = { ...jump(0, 8, base), heading: 0, target: { x: 0, z: 8 } };
    expect(steerChute(start, neutral, base).chute.y).toBeCloseTo(18 - STEP, 9);
    const world: GlideWorld = {
      ...base,
      touches: (x, y, z, r) => (Math.abs(z) < 1 && y < 19 - 1e-9) || base.touches(x, y, z, r),
    };
    const next = steerChute(start, neutral, world).chute;
    expect(next.y).toBe(18);
    expect(next.z).toBeCloseTo(5 * STEP, 9);
  });

  it("waits over a closed court and stands on the nearest free place in the end", () => {
    // Walls all round higher than the figure, and nobody can stand in the court.
    const court = airOf([], (x, z) => Math.hypot(x, z) < 6);
    const world: GlideWorld = {
      ...court,
      touches: (x, _y, z) => Math.abs(Math.hypot(x, z) - 5) < 1,
      topAt: () => 30,
    };
    const trip = descend(0, 10, world);
    expect(trip.path.length - 1).toBe(LONGEST_STEPS);
    expect(Math.hypot(trip.landed.x, trip.landed.z)).toBeGreaterThanOrEqual(6);
    expect(Math.max(...trip.path.map(({ y }) => y))).toBe(20);
  });
});
