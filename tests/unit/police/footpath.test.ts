// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: the way of an officer on foot, round vehicles and walls.
import { describe, expect, it } from "vitest";
import { findFootpath } from "../../../src/police/footpath";

const free = () => true;
const lengthOf = (way: readonly { x: number; z: number }[]) =>
  way.slice(1).reduce((sum, { x, z }, i) => {
    const from = way[i] as { x: number; z: number };
    return sum + Math.hypot(x - from.x, z - from.z);
  }, 0);

describe("the way of an officer on foot (REQ-061)", () => {
  it("is a straight line where nothing stands in between", () => {
    const [from, to] = [
      { x: 1, z: 2 },
      { x: 5, z: 5 },
    ];
    expect(findFootpath(from, to, free)).toEqual([from, to]);
  });

  it("goes round a wall and never through it", () => {
    // A wall from x = -3 to 3 between z = 1.8 and 2.2.
    const open = (x: number, z: number) => Math.abs(x) > 3 || Math.abs(z - 2) > 0.2;
    const way = findFootpath({ x: 0, z: 0 }, { x: 0, z: 4 }, open);
    if (!way) throw new Error("no way");
    expect([way[0], way.at(-1)]).toEqual([
      { x: 0, z: 0 },
      { x: 0, z: 4 },
    ]);
    way.slice(1).forEach(({ x, z }, i) => {
      const from = way[i] as { x: number; z: number };
      for (let t = 0; t <= 1; t += 0.02) {
        // Between two tested places 10 cm apart it may cut the corner by less than that.
        const [px, pz] = [from.x + (x - from.x) * t, from.z + (z - from.z) * t];
        expect(Math.abs(px) > 2.9 || Math.abs(pz - 2) > 0.1).toBe(true);
      }
    });
    // The shortest way round the end of the wall is 7.2 m; the grid adds a little.
    expect(lengthOf(way)).toBeGreaterThan(7);
    expect(lengthOf(way)).toBeLessThan(8.5);
    expect(way.length).toBeLessThan(7);
  });

  it("starts over the middle of the own square when the next one is behind a corner", () => {
    // The wall begins at x = 0.05: from (0.15, 0.15) every place beyond it is hidden.
    const open = (x: number, z: number) => x <= 0.05 || z <= 0.2 || z >= 3;
    const [from, to] = [
      { x: 0.15, z: 0.15 },
      { x: 0.15, z: 4 },
    ];
    const way = findFootpath(from, to, open);
    expect(way?.slice(0, 2)).toEqual([from, { x: 0, z: 0 }]);
    expect(way?.at(-1)).toEqual(to);
  });

  it("finds none into a closed place, nor to one that is taken", () => {
    const ring = (x: number, z: number) => Math.abs(Math.hypot(x, z - 6) - 2) > 0.5;
    expect(findFootpath({ x: 0, z: 0 }, { x: 0, z: 6 }, ring)).toBeUndefined();
    expect(findFootpath({ x: 0, z: 0 }, { x: 0, z: 6 }, (_x, z) => z < 5)).toBeUndefined();
  });

  it("finds none that is longer than an officer walks", () => {
    expect(findFootpath({ x: 0, z: 0 }, { x: 0, z: 30 }, free)).toBeUndefined();
    const open = (x: number, z: number) => Math.abs(x) > 12 || Math.abs(z - 2) > 0.2;
    expect(findFootpath({ x: 0, z: 0 }, { x: 0, z: 4 }, open)).toBeUndefined();
  });
});
