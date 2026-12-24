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
  stepChute,
  type Chute,
  type ChuteWorld,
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
      chute: { x: 3, y, z: 4, heading: 1, steps: 0, target: undefined },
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
