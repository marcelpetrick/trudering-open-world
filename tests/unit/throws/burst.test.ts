// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096, REQ-097: the drops of a burst, its mark, who reacts, and how loud it is.
import { describe, expect, it } from "vitest";
import { createRandom } from "../../../src/fx/random";
import {
  loudness,
  markOf,
  muzzleSmoke,
  PAINTS,
  paintOf,
  REACH,
  shakenDrops,
  splashScale,
  spray,
  WATER,
} from "../../../src/throws/burst";
import type { Burst } from "../../../src/throws/flight";

const burst = (over: Partial<Burst> = {}): Burst => ({
  ...{ load: "water", colour: WATER, on: "house", x: 5, y: 3, z: 7, nx: 0, ny: 0, nz: -1 },
  ...over,
});
const range = (values: readonly number[]) => [Math.min(...values), Math.max(...values)] as const;

describe("the drops", () => {
  it.each([
    ["water", 36, 6, [3, 7], [0.5, 0.9], [0.3, 0.1]],
    ["paint", 28, 4, [2, 5], [0.4, 0.7], [0.34, 0.12]],
  ] as const)("of %s fly outwards and fall", (load, drops, mist, speeds, lives, sizes) => {
    for (const [nx, ny, nz] of [
      [0, 0, -1],
      [0, 1, 0],
      [0.6, 0.8, 0],
      [0, -1, 0],
    ] as const) {
      const all = spray(burst({ load, nx, ny, nz }), 1, createRandom(3));
      expect(all).toHaveLength(drops + mist);
      const heavy = all.slice(0, drops);
      for (const { vx, vy, vz, x, y, z, rise, floor, glow, age } of heavy) {
        const speed = Math.hypot(vx, vy, vz);
        // At most 60° off the normal, so away from the wall.
        expect((vx * nx + vy * ny + vz * nz) / speed).toBeGreaterThan(0.499);
        expect([x, y, z, rise, floor, glow, age]).toEqual([5, 3, 7, -9.81, 1, false, 0]);
      }
      const [slow, fast] = range(heavy.map(({ vx, vy, vz }) => Math.hypot(vx, vy, vz)));
      expect(slow).toBeGreaterThanOrEqual(speeds[0]);
      expect(fast).toBeLessThanOrEqual(speeds[1]);
      expect(fast - slow).toBeGreaterThan((speeds[1] - speeds[0]) / 2);
      const [short, long] = range(heavy.map(({ life }) => life));
      expect(short).toBeGreaterThanOrEqual(lives[0]);
      expect(long).toBeLessThanOrEqual(lives[1]);
      expect(new Set(heavy.map(({ size0, size1 }) => `${size0} ${size1}`))).toEqual(
        new Set([sizes.join(" ")]),
      );
      // The mist grows and stands in the air.
      for (const puff of all.slice(drops)) {
        expect(puff.size1).toBeGreaterThan(2);
        expect(puff.size1).toBeGreaterThan(puff.size0);
        expect([puff.rise, puff.alpha1]).toEqual([0, 0]);
      }
    }
  });

  it.each(["water", "paint"] as const)(
    "of %s are the same burst, only larger, for a camera far away",
    (load) => {
      for (const [nx, ny] of [
        [0, 1],
        [1, 0],
      ] as const) {
        const at = burst({ load, nx, ny, nz: 0 });
        const near = spray(at, 1, createRandom(3));
        expect(spray(at, 1, createRandom(3), 1)).toEqual(near);
        const far = spray(at, 1, createRandom(3), 3);
        expect(far).toHaveLength(near.length);
        far.forEach((drop, index) => {
          const small = near[index] as typeof drop;
          for (const key of ["vx", "vy", "vz", "size0", "size1", "rise"] as const)
            expect(drop[key]).toBeCloseTo(3 * small[key], 9);
          for (const key of ["x", "y", "z", "life", "alpha0", "alpha1", "drag", "r"] as const)
            expect(drop[key]).toBe(small[key]);
        });
      }
    },
  );

  it("grow with the distance of the camera from 15 m on, up to three times at 45 m", () => {
    expect([0, 6, 15, 30, 45, 200].map(splashScale)).toEqual([1, 1, 1, 2, 3, 3]);
  });

  it("of paint have its colour, and those of water are a light blue", () => {
    const [red] = spray(burst({ load: "paint", colour: 0xff8000 }), 0, createRandom(1));
    expect([red?.r, red?.g, red?.b]).toEqual([1, 128 / 255, 0]);
    const [wet] = spray(burst(), 0, createRandom(1));
    expect(wet?.b).toBeGreaterThan(wet?.r ?? 1);
    expect(wet?.r).toBeGreaterThan(0.5);
  });

  it("spread to all sides", () => {
    const all = spray(burst({ nx: 0, ny: 1, nz: 0 }), 0, createRandom(9)).slice(0, 36);
    const quarters = new Set(all.map(({ vx, vz }) => `${vx > 0} ${vz > 0}`));
    expect(quarters.size).toBe(4);
  });
});

it("a shot leaves 8 grey puffs that fly ahead of the muzzle", () => {
  const puffs = muzzleSmoke({ x: 1, y: 2, z: 3, heading: Math.PI / 2 }, createRandom(5));
  expect(puffs).toHaveLength(8);
  for (const { x, y, z, vx, r, g, b, alpha1, rise } of puffs) {
    expect([x, y, z, alpha1]).toEqual([1, 2, 3, 0]);
    expect(vx).toBeGreaterThan(1);
    expect([g, b]).toEqual([r, r]);
    expect(rise).toBeGreaterThan(0);
  }
});

it("somebody who is wet shakes two drops off, from the chest to the head and to the sides", () => {
  const random = createRandom(4);
  const all = Array.from({ length: 40 }, () => shakenDrops({ x: 2, z: 3 }, 10, random)).flat();
  expect(all).toHaveLength(80);
  for (const { x, z, floor, vx, vy, vz, rise } of all) {
    expect([x, z, floor, rise]).toEqual([2, 3, 10, -9.81]);
    const level = Math.hypot(vx, vz);
    expect(level).toBeGreaterThanOrEqual(1);
    expect(level).toBeLessThanOrEqual(2.2);
    expect(vy).toBeGreaterThan(0);
  }
  const [low, high] = range(all.map(({ y }) => y));
  expect(low).toBeGreaterThanOrEqual(11.1);
  expect(high).toBeLessThanOrEqual(11.7);
  expect(high - low).toBeGreaterThan(0.4);
  expect(new Set(all.map(({ vx, vz }) => `${vx > 0} ${vz > 0}`)).size).toBe(4);
});

describe("the mark", () => {
  const groundAt = (x: number) => x / 10;
  it("is 2.4 m wide on what the balloon has hit", () => {
    for (const on of ["ground", "house", "plant", "barrier", "thing"] as const) {
      const at = burst({ on });
      expect(markOf(at, groundAt)).toEqual({ at, size: 2.4 });
    }
  });

  it("lies smaller on the ground below a person or a car", () => {
    for (const on of ["person", "body"] as const) {
      expect(markOf(burst({ on, nx: 1, nz: 0 }), groundAt)).toEqual({
        at: burst({ on: "ground", y: 0.5, nx: 0, ny: 1, nz: 0 }),
        size: 1.4,
      });
    }
  });
});

it("takes the six colours in turn", () => {
  expect(new Set(PAINTS).size).toBe(6);
  expect([0, 1, 5, 6, 13].map(paintOf)).toEqual([0, 1, 5, 0, 1].map((index) => PAINTS[index]));
});

it("wets farther than it paints, and is quieter with the distance", () => {
  expect(REACH).toEqual({ water: 2.5, paint: 1.5 });
  expect([0, 12, 24, 48, 200, 200.1].map(loudness)).toEqual([1, 1, 0.5, 0.25, 0.25, 0]);
});
