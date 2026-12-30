// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: where the meadow may grow.
import { describe, expect, it, vi } from "vitest";
import { lawnShare, meadowGround, openLand, type MeadowPlaces } from "../../../src/meadow/ground";

const BOUNDS = { xMin: -10, zMin: -20, xMax: 30, zMax: 20 };
/** The map with these square metres of lawn, by column and row from the north-west corner. */
function lawnsOf(isLawn: (column: number, row: number) => boolean) {
  const bits = new Uint8Array(200);
  for (let cell = 0; cell < 1600; cell++)
    if (isLawn(cell % 40, Math.floor(cell / 40)))
      bits[cell >> 3] = (bits[cell >> 3] as number) | (1 << (cell & 7));
  return bits;
}
const HOUSE = [
  { x: 0, z: 0 },
  { x: 0, z: 10 },
  { x: 10, z: 10 },
  { x: 10, z: 0 },
];
const places = (of: Partial<MeadowPlaces> = {}): MeadowPlaces => ({
  lawns: lawnsOf(() => true),
  bounds: BOUNDS,
  coverAt: () => undefined,
  courtAt: () => undefined,
  inHouse: () => false,
  ramps: [],
  houses: [],
  goals: [],
  heightAt: (x) => x,
  ...of,
});

describe("REQ-079 the ground of the meadow", () => {
  it("has the share of lawn of the nine square metres around a place", () => {
    const share = lawnShare(
      lawnsOf((column) => column >= 20),
      BOUNDS,
    );
    // Column 20 starts at x = 10.
    expect(share(15, 0)).toBe(1);
    expect(share(10.5, 0)).toBeCloseTo(0.75);
    expect(share(9.5, 0)).toBe(0);
    expect(share(5, 0)).toBe(0);
  });

  it("has no lawn at the rim of the world and outside", () => {
    const share = lawnShare(
      lawnsOf(() => true),
      BOUNDS,
    );
    expect(share(0, 0)).toBe(1);
    for (const [x, z] of [
      [-9.5, 0],
      [29.5, 0],
      [0, -19.5],
      [0, 19.5],
      [500, 0],
      [0, -500],
    ] as const)
      expect(share(x, z)).toBe(0);
  });

  it("is bare on streets, paths, courts and ramps and in houses, and a verge has grass", () => {
    const { coverAt, heightAt } = meadowGround(
      places({
        coverAt: (x) => (x < 0 ? "carriageway" : x < 1 ? "sidewalk" : x < 2 ? "other" : undefined),
        courtAt: (x) => (x > 5 && x < 6 ? "other" : undefined),
        inHouse: (x) => x > 7 && x < 8,
        ramps: [{ x: 10, z: 0, heading: Math.PI / 2, length: 4, height: 1, y: 0 }] as never,
      }),
    );
    expect([-1, 0.5, 1.5, 3, 5.5, 7.5, 11, 20].map((x) => coverAt(x, 0))).toEqual([
      ...["bare", "bare", "verge", undefined, "bare", "bare", "bare", undefined],
    ]);
    expect(heightAt(3, 0)).toBe(3);
  });

  it("works out the direction of a ramp once, not for each tuft", () => {
    const heading = vi.fn(() => Math.PI / 2);
    const ramp = {
      ...{ x: 10, z: 0, length: 4, height: 1 },
      get heading() {
        return heading();
      },
    };
    const { coverAt } = meadowGround(places({ ramps: [ramp] }));
    const bare = Array.from({ length: 41 }, (_, i) => i / 2).filter((x) => coverAt(x, 0));
    expect(bare).toEqual([10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14]);
    expect(heading).toHaveBeenCalledTimes(1);
  });

  it("is bare on the earth before and beside a ramp", () => {
    const ramp = { x: 10, z: 0, heading: Math.PI / 2, length: 4, height: 1 };
    const { coverAt } = meadowGround(places({ ramps: [{ ...ramp, apron: [0, 0] }] as never }));
    expect([-3, -1, 9, 13, 15].map((x) => coverAt(x, 0))).toEqual([
      ...[undefined, "bare", "bare", "bare", undefined],
    ]);
    expect([3.7, 3.9].map((z) => coverAt(9, z))).toEqual(["bare", undefined]);
  });

  it("is bare where a house or a court covers a verge", () => {
    const over = (of: Partial<MeadowPlaces>) =>
      meadowGround(places({ coverAt: () => "other", ...of })).coverAt(0, 0);
    expect(over({ inHouse: () => true })).toBe("bare");
    expect(over({ courtAt: () => "sidewalk" })).toBe("bare");
    expect(over({})).toBe("verge");
  });

  it("is mown near houses and goals, and open far from them, without a step", () => {
    const open = openLand([HOUSE], [[200, 0, 0, 5]]);
    expect(open(5, 5)).toBe(0);
    expect(open(16, 0)).toBe(0);
    expect(open(80, 0)).toBe(1);
    expect(open(200, 4)).toBeLessThan(0.05);
    expect(meadowGround(places({ houses: [HOUSE] })).openAt(80, 0)).toBe(1);
    let last = open(0, 3);
    for (let x = 0.5; x < 250; x += 0.5) {
      const now = open(x, 3);
      expect(Math.abs(now - last)).toBeLessThan(0.05);
      last = now;
    }
  });
});
