// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { beltAround } from "../../../src/car/belt";

describe("the belt of a tank track (REQ-058)", () => {
  // Two equal wheels 4 m apart: two straight runs and two half circles.
  const belt = beltAround([
    { z: -2, y: 1, radius: 0.5 },
    { z: 2, y: 1, radius: 0.5 },
  ]);

  it("is as long as its runs and bends together", () => {
    expect(belt.length).toBeCloseTo(8 + Math.PI, 9);
  });

  it("runs forwards over the top and backwards along the ground", () => {
    const half = Math.PI / 2;
    const top = belt.at(half + 1);
    expect([top.z, top.y, top.angle]).toEqual([
      expect.closeTo(-1, 9),
      expect.closeTo(1.5, 9),
      expect.closeTo(0, 9),
    ]);
    const front = belt.at(half + 4 + half / 2);
    expect([front.z, front.y]).toEqual([expect.closeTo(2.5, 9), expect.closeTo(1, 9)]);
    const ground = belt.at(half + 4 + half + 3);
    expect([ground.z, ground.y]).toEqual([expect.closeTo(-1, 9), expect.closeTo(0.5, 9)]);
    expect(Math.cos(ground.angle)).toBeCloseTo(-1, 9);
  });

  it("closes: a full round and a way below 0 lead to the same place", () => {
    for (const way of [-0.3, belt.length - 0.3, 2 * belt.length - 0.3])
      expect(belt.at(way).z).toBeCloseTo(belt.at(-0.3).z, 9);
    const [start, end] = [belt.at(0), belt.at(belt.length - 1e-9)];
    expect(Math.hypot(start.z - end.z, start.y - end.y)).toBeLessThan(1e-6);
  });

  it("touches wheels of different size without a gap or a jump", () => {
    const wheels = [
      { z: -3, y: 0.8, radius: 0.36 },
      { z: 3, y: 0.7, radius: 0.3 },
      { z: 2, y: 0.4, radius: 0.4 },
      { z: -2, y: 0.4, radius: 0.4 },
    ];
    const uneven = beltAround(wheels);
    const STEP = 0.01;
    for (let way = 0; way < uneven.length; way += STEP) {
      const [a, b] = [uneven.at(way), uneven.at(way + STEP)];
      const gone = Math.hypot(a.z - b.z, a.y - b.y);
      expect(gone).toBeLessThan(STEP + 1e-6);
      expect(gone).toBeGreaterThan(STEP * 0.98);
      // No link cuts into a wheel.
      for (const { z, y, radius } of wheels)
        expect(Math.hypot(a.z - z, a.y - y)).toBeGreaterThan(radius - 1e-9);
    }
    expect(uneven.at(uneven.length / 2).y).toBeGreaterThanOrEqual(0);
    expect(Math.min(...Array.from({ length: 200 }, (_, i) => uneven.at(i * 0.1).y))).toBeCloseTo(
      0,
      9,
    );
  });
});
