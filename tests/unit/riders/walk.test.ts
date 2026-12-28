// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: the search for the ways of the guests, round everything and in pieces.
import { describe, expect, it } from "vitest";
import { allAtOnce } from "../../../src/guard/steps";
import { apart, type Spot } from "../../../src/police/footpath";
import { coverOf, findWalk, lineCost, type Price } from "../../../src/riders/walk";

const HOME = { x: 0, z: 0 };
const plain: Price = () => 1;
/** Ground with a price in some places, and good ground elsewhere. */
const mixed = (price: number, isThere: (x: number, z: number) => boolean): Price => {
  return (x, z) => (isThere(x, z) ? price : 1);
};
const search = (goals: readonly Spot[], price: Price, from: Spot = HOME, within = 12) =>
  allAtOnce(findWalk(from, goals, price, within));
const lengthOf = (from: Spot, way: readonly Spot[]) =>
  way.reduce((sum, spot, i) => sum + apart(spot, way[i - 1] ?? from), 0);

describe("the cover of a box (REQ-090)", () => {
  it("turns with the box and has a margin", () => {
    const box = { x: 1, z: 2, heading: Math.PI / 2, halfLength: 3, halfWidth: 1 };
    const covers = coverOf(box, 0.5);
    expect([covers(4.4, 2), covers(4.6, 2), covers(1, 3.4), covers(1, 3.6)]).toEqual([
      ...[true, false, true, false],
    ]);
  });
});

describe("the price of a straight line (REQ-090)", () => {
  it("is its length times the price of the ground", () => {
    expect(lineCost(HOME, { x: 3, z: 4 }, plain)).toBeCloseTo(5, 9);
    expect(lineCost(HOME, { x: 0, z: 4 }, () => 8)).toBeCloseTo(32, 9);
    expect(lineCost(HOME, HOME, plain)).toBe(0);
  });

  it("is Infinity through something solid, but they may get out of it once", () => {
    const start = mixed(Infinity, (x) => x < 0.5);
    const both = mixed(Infinity, (x) => x < 0.5 || (x > 2 && x < 2.5));
    const to = { x: 4, z: 0 };
    expect(lineCost(HOME, to, start)).toBeGreaterThan(4);
    expect(lineCost(HOME, to, start)).toBeLessThan(Infinity);
    expect(lineCost(HOME, to, both)).toBe(Infinity);
    expect(lineCost(HOME, to, () => Infinity)).toBe(Infinity);
    // Whoever stands just beside it does not go in.
    expect(
      lineCost(
        { x: -0.1, z: 0 },
        to,
        mixed(Infinity, (x) => x > -0.05 && x < 1),
      ),
    ).toBe(Infinity);
  });
});

describe("the way (REQ-090)", () => {
  it("is one straight line on free ground, to the nearest goal", () => {
    const goals = [
      { x: 9, z: 0 },
      { x: 0.9, z: 3.1 },
      { x: 99, z: 0 },
    ];
    expect(search(goals, plain)).toEqual({ way: [goals[1]], goal: 1 });
    expect(search([goals[0] as Spot], plain)).toEqual({ way: [goals[0]], goal: 0 });
  });

  it("goes round a wall and never through it", () => {
    const wall = mixed(Infinity, (x, z) => Math.abs(x - 2) < 0.3 && z < 4);
    const goal = { x: 4, z: 0 };
    const { way } = search([goal], wall) ?? { way: [] };
    expect(way.at(-1)).toEqual(goal);
    let from: Spot = HOME;
    for (const to of way) {
      expect(lineCost(from, to, wall)).toBeLessThan(Infinity);
      from = to;
    }
    expect(lengthOf(HOME, way)).toBeGreaterThan(8.9);
    expect(lengthOf(HOME, way)).toBeLessThan(10);
  });

  it("is none when all is shut, or when no goal is near enough", () => {
    const ring = mixed(Infinity, (x, z) => Math.abs(Math.hypot(x, z) - 3) < 0.5);
    expect(search([{ x: 6, z: 0 }], ring)).toBeUndefined();
    expect(search([{ x: 13, z: 0 }], plain)).toBeUndefined();
    expect(search([{ x: 0, z: -13 }], plain)).toBeUndefined();
    expect(search([], plain)).toBeUndefined();
    // The goal itself is covered.
    expect(
      search(
        [{ x: 6, z: 0 }],
        mixed(Infinity, (x) => x > 5),
      ),
    ).toBeUndefined();
  });

  it("does not search when something covers the only goal", () => {
    let asked = 0;
    const price: Price = (x) => {
      asked += 1;
      return x > 5 ? Infinity : 1;
    };
    expect(search([{ x: 6, z: 0 }], price)).toBeUndefined();
    expect(asked).toBe(1);
  });

  it("takes dear ground only when the way round it costs more", () => {
    const goal = { x: 4, z: 0 };
    const long = (price: number) =>
      lengthOf(
        HOME,
        search(
          [goal],
          mixed(price, (x, z) => x > 1 && x < 3 && z < 3),
        )?.way ?? [],
      );
    // Straight on: 4 m, two of them dear. Round it: about 8 m.
    expect(long(1.5)).toBeCloseTo(4, 6);
    expect(long(8)).toBeGreaterThan(7);
    expect(long(8)).toBeLessThan(9);
  });

  it("finds a narrow gap between the large squares, but only near by", () => {
    // The squares of 0.4 m are at 0.8 and 1.2 m, and the way between two walls is at 1 m.
    const walls = (length: number) =>
      mixed(Infinity, (x, z) => x > 2 && x < 2 + length && Math.abs(z - 1) > 0.15);
    const goal = { x: 8, z: 1 };
    expect(search([goal], walls(4), { x: 0, z: 0 })?.way.at(-1)).toEqual(goal);
    const far = { x: 30, z: 1 };
    expect(search([far], walls(4), HOME, 40)).toBeUndefined();
  });

  it("does not miss a thin fence between two squares of a narrow place", () => {
    // The squares are at 0.8 and 1.2 m: only the place between them touches the fence.
    const fence: Price = (_, z) => (Math.abs(z - 1) < 0.02 ? Infinity : 4);
    expect(search([{ x: 0, z: 2 }], fence)).toBeUndefined();
  });

  it("begins also in something solid, when its edge is near, and gets out the short way", () => {
    const inside = (deep: number) => mixed(Infinity, (x) => x < deep);
    const goal = { x: 5, z: 0 };
    expect(search([goal], inside(0.7))?.way.at(-1)).toEqual(goal);
    expect(search([goal], inside(2))).toBeUndefined();
    // The goal is on the other side of the thing, 1 m thick: they go back and round it.
    const thing = mixed(Infinity, (x, z) => x > -0.1 && x < 0.9 && Math.abs(z) < 2);
    const { way } = search([{ x: 3, z: 0 }], thing) ?? { way: [] };
    expect(way[0]?.x).toBeLessThan(-0.1);
  });

  it("goes round a car on dear ground, also from its very edge", () => {
    // They stand on the carriageway, just inside the margin of a car: straight through is shorter.
    const road: Price = (x, z) => (Math.abs(x) < 1.8 && z > -0.1 && z < 4 ? Infinity : 8);
    const goal = { x: 0, z: 6 };
    const { way } = search([goal], road) ?? { way: [] };
    expect(way.at(-1)).toEqual(goal);
    expect(lengthOf(HOME, way)).toBeGreaterThan(7);
    expect(lineCost(HOME, goal, road)).toBe(Infinity);
  });

  it("asks at most some hundred times about the ground in one piece", () => {
    let asked = 0;
    let most = 0;
    const wall = mixed(Infinity, (x, z) => Math.abs(x - 20) < 0.3 && z < 30);
    const steps = findWalk(
      HOME,
      [{ x: 30, z: 0 }],
      (x, z) => {
        asked += 1;
        return wall(x, z);
      },
      40,
    );
    let pieces = 0;
    for (let step = steps.next(); ; step = steps.next()) {
      most = Math.max(most, asked);
      asked = 0;
      pieces += 1;
      if (!step.done) continue;
      expect(step.value?.way.at(-1)).toEqual({ x: 30, z: 0 });
      break;
    }
    expect(pieces).toBeGreaterThan(20);
    expect(most).toBeLessThan(500);
  });
});
