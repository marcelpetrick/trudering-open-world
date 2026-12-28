// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-091: the traffic looks only at the people beside its lanes, and decides the same as before.
import { describe, expect, it } from "vitest";
import { nearestOnLane, type Lane } from "../../../src/npc/graph";
import { createTrafficGrid } from "../../../src/npc/trafficGrid";
import { createRng } from "../../../src/rng";
import { graphOf, lane } from "./fixtures";

const HALF_WIDTH = 1.3;
const HERE = { x: 0, z: 0 };
type Point = readonly [number, number];

const laneOf = (...points: Point[]) => graphOf([lane(points, 30, [], { to: 0 })]).lanes[0] as Lane;
const person = (x: number, z: number, radius = 0.3) => ({ x, z, radius });

function gridOf(
  bodies: Parameters<ReturnType<typeof createTrafficGrid>["fill"]>[0],
  cell?: number,
) {
  const grid = createTrafficGrid(HALF_WIDTH, cell);
  grid.fill(bodies);
  return grid;
}

/** The numbers of those near the lane, each once and in their order. */
const near = (grid: ReturnType<typeof gridOf>, one: Lane, place = HERE, range = 1000) =>
  [...new Set(grid.near(one, place, range))].sort((a, b) => a - b);

/** The people that count on a lane when each of them is measured, as the traffic does it. */
function measured(one: Lane, people: ReturnType<typeof person>[]) {
  return people.filter(({ x, z, radius }) => {
    const reach = HALF_WIDTH + radius;
    const inside =
      x >= Math.min(...one.xs) - reach &&
      x <= Math.max(...one.xs) + reach &&
      z >= Math.min(...one.zs) - reach &&
      z <= Math.max(...one.zs) + reach;
    return inside && Math.abs(nearestOnLane(one, x, z).offset) <= reach;
  });
}

describe("the grid of the traffic (REQ-091)", () => {
  it("leaves out who is far from the lane", () => {
    const people = [person(8, 100), person(1, -60), person(0, -20)];
    expect(near(gridOf(people), laneOf([0, 0], [0, -80]))).toEqual([1, 2]);
  });

  it("has what is wide on its own list: boxes, a blanket, and circles of more than 0.5 m", () => {
    const at = person(0, -5);
    const grid = gridOf([
      person(0, -5, 0.5),
      person(0, -5, 0.51),
      { ...at, box: { heading: 0 } },
      { ...at, stopAtContact: true },
    ]);
    expect([near(grid, laneOf([0, 0], [0, -8])), grid.wide]).toEqual([[0], [1, 2, 3]]);
  });

  it("leaves out who is beyond the range, also on a lane that leads on", () => {
    // A cell is 16 m long, so somebody a little farther away may still be given.
    const grid = gridOf([person(0, -10), person(0, -69), person(0, -110)]);
    const long = laneOf([0, 0], [0, -300]);
    expect(near(grid, long, HERE, 70)).toEqual([0, 1]);
    expect(near(grid, long, { x: 0, z: -170 }, 70)).toEqual([2]);
  });

  it("leaves out who is before or behind the part of the lane that matters (REQ-073)", () => {
    const grid = gridOf([person(0, -10), person(0, -100), person(3, -110), person(0, -250)]);
    const long = laneOf([0, 0], [0, -300]);
    const between = (from: number, to: number) => [
      ...new Set(grid.near(long, HERE, 1000, from, to)),
    ];
    // A cell is 16 m long, so somebody a little farther away may still be given.
    expect(between(95, 120).sort()).toEqual([1, 2]);
    expect(between(-10, 60)).toEqual([0]);
    expect(between(130, 200)).toEqual([]);
    expect(between(130, Infinity)).toEqual([3]);
  });

  it("forgets the bodies of the step before", () => {
    const grid = gridOf([person(0, -5), person(0, -6), person(0, -7, 1)]);
    const one = laneOf([0, 0], [0, -8]);
    expect([near(grid, one), grid.wide]).toEqual([[0, 1], [2]]);
    grid.fill([person(0, -4)]);
    expect([near(grid, one), near(grid, one), grid.wide]).toEqual([[0], [0], []]);
    grid.fill([]);
    expect(near(grid, one)).toEqual([]);
  });

  it("finds who is in line with a lane but beyond a sharp corner of it", () => {
    // The nearest point is the corner at (50, 0), and there the person is 0 m beside the first part.
    const zigzag = laneOf([0, 0], [50, 0], [49, 10], [100, 50]);
    const beyond = person(68, 0);
    expect(measured(zigzag, [beyond])).toEqual([beyond]);
    expect(near(gridOf([beyond]), zigzag)).toEqual([0]);
  });

  it("finds everybody around a lane that is only a point", () => {
    const people = [person(16.5, 0), person(14.5, 1.5)];
    expect(near(gridOf(people), laneOf([15, 0], [15, 0]))).toEqual([0, 1]);
  });

  it.each([16, 5])("misses nobody who counts, on 400 lanes with cells of %i m", (cell) => {
    const rng = createRng(7);
    let [counted, given, asked, partly] = [0, 0, 0, 0];
    for (let k = 0; k < 400; k++) {
      const points: Point[] = [[rng.range(-90, 90), rng.range(-90, 90)]];
      let heading = rng.range(0, 2 * Math.PI);
      // Every third lane has sharp corners.
      const turn = k % 3 === 0 ? Math.PI : 0.7;
      for (let i = rng.int(6); i >= 0; i--) {
        const [x, z] = points.at(-1) as Point;
        const step = rng.range(1, 40);
        points.push([x + step * Math.sin(heading), z + step * Math.cos(heading)]);
        heading += rng.range(-turn, turn);
      }
      const one = laneOf(...points);
      const people = Array.from({ length: 300 }, () =>
        person(rng.range(-150, 150), rng.range(-150, 150), rng.range(0.2, 0.5)),
      );
      const found = new Set(near(gridOf(people, cell), one).map((i) => people[i]));
      const count = measured(one, people);
      expect(count.filter((body) => !found.has(body))).toEqual([]);
      const from = rng.range(0, one.length);
      const to = from + rng.range(0, 20);
      const grid = gridOf(people, cell);
      const all = near(grid, one);
      const part = new Set(grid.near(one, HERE, 1000, from, to));
      // Also who is farther aside than the lane reaches: a car may still wait for them.
      const lost = all.filter((i) => {
        const { x, z } = people[i] as ReturnType<typeof person>;
        const { s } = nearestOnLane(one, x, z);
        const isBeside = x >= Math.min(...one.xs) - 1.8 && x <= Math.max(...one.xs) + 1.8;
        const isAcross = z >= Math.min(...one.zs) - 1.8 && z <= Math.max(...one.zs) + 1.8;
        return s >= from && s <= to && isBeside && isAcross && !part.has(i);
      });
      expect(lost).toEqual([]);
      partly += part.size;
      counted += count.length;
      given += found.size;
      asked += people.length;
    }
    expect(counted).toBeGreaterThan(300);
    expect(given / asked).toBeLessThan(cell === 16 ? 0.2 : 0.1);
    expect(partly / given).toBeLessThan(0.7);
  });
});
