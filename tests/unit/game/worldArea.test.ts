// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-049: the playable area is every circle of the world, inside the bounds of the ground.
import { describe, expect, it } from "vitest";
import { fitsBounds, readWorldArea } from "../../../src/game/worldArea";

const bounds = { xMin: -20, zMin: -10, xMax: 60, zMax: 30 };

describe("the bounds", () => {
  it("hold a circle up to its rim on each side", () => {
    const fits = (x: number, z: number) => fitsBounds(bounds, x, z, 2);
    expect([fits(-18, 0), fits(58, 0), fits(0, -8), fits(0, 28)]).toEqual([true, true, true, true]);
    expect([fits(-18.1, 0), fits(58.1, 0), fits(0, -8.1), fits(0, 28.1)]).toEqual([
      ...[false, false, false, false],
    ]);
  });
});

describe("one circle around the middle", () => {
  const area = readWorldArea({ extent: 12, radius: 10 });

  it("is the area of a world without a list of circles", () => {
    expect(area.bounds).toEqual({ xMin: -12, zMin: -12, xMax: 12, zMax: 12 });
    expect(area.circles).toEqual([[0, 0, 10]]);
    expect([area.contains(6, 8), area.contains(6, 8.1), area.contains(-10, 0)]).toEqual([
      ...[true, false, true],
    ]);
  });

  it("keeps the fly target on the rim plus the margin, and inside the bounds", () => {
    expect(area.clampFlyTarget(3, -4, 1)).toEqual({ x: 3, z: -4 });
    expect(area.clampFlyTarget(6.6, 8.8, 1)).toEqual({ x: 6.6, z: 8.8 });
    // 50 m out along the 3-4-5 direction, back to 11 m.
    const far = area.clampFlyTarget(-30, 40, 1);
    expect(far.x).toBeCloseTo(-6.6, 9);
    expect(far.z).toBeCloseTo(8.8, 9);
    expect(area.clampFlyTarget(100, 0, 5)).toEqual({ x: 12, z: 0 });
    expect(area.clampFlyTarget(0, -100, 5)).toEqual({ x: 0, z: -12 });
  });
});

describe("two circles", () => {
  const area = readWorldArea({
    ...{ extent: 1, radius: 1, bounds },
    area: {
      circles: [
        [0, 0, 10],
        [40, 10, 15],
      ],
    },
  });

  it("are both playable, and the gap between them is not", () => {
    expect(area.bounds).toBe(bounds);
    expect([area.contains(0, 10), area.contains(40, 25), area.contains(49, 22)]).toEqual([
      ...[true, true, true],
    ]);
    expect([area.contains(17, 4), area.contains(0, 10.1), area.contains(49, 22.1)]).toEqual([
      ...[false, false, false],
    ]);
    // Inside the circle, but outside the bounds.
    expect(area.contains(0, -10)).toBe(true);
    expect(readWorldArea({ extent: 9, radius: 10 }).contains(0, -9.5)).toBe(false);
  });

  it("bring the fly target back to the nearer one", () => {
    const back = (x: number, z: number) => {
      const place = area.clampFlyTarget(x, z, 0);
      return [place.x, place.z];
    };
    expect(back(14, 0)).toEqual([10, 0]);
    expect(back(22, 10)).toEqual([25, 10]);
    expect(back(40, 28)).toEqual([40, 25]);
    // 9 and 12 m from the middle of the second circle is its rim; twice as far comes back to it.
    expect(back(58, 34)).toEqual([expect.closeTo(49, 9), expect.closeTo(22, 9)]);
    expect(back(49, 22)).toEqual([49, 22]);
  });
});
