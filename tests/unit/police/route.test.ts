// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createRoads } from "../../../src/police/route";
import { graphOf, junction, lane, straight, town } from "../npc/fixtures";

describe("the way over the lanes (REQ-051)", () => {
  it("finds the lanes near a point, the closest first", () => {
    const roads = createRoads(town());
    const near = roads.near(0, 50, 10);
    // Lanes 24 (southwards, x = -1.5) and 25 (northwards, x = 1.5) of the street at x = 0.
    expect(near.map(({ lane: index }) => index)).toEqual([24, 25]);
    expect(near[0]).toMatchObject({ s: 650, heading: 0 });
    expect(near[0]?.gap).toBeCloseTo(1.5, 9);
    expect(near[1]?.s).toBeCloseTo(550, 9);
    expect(Math.abs(near[1]?.heading ?? 0)).toBeCloseTo(Math.PI, 9);
    expect(roads.near(50, 50, 40)).toEqual([]);
  });

  it("measures the way by road through a junction", () => {
    const roads = createRoads(junction());
    // The goal is 50 m along lane 4, which leaves the junction to the east.
    const field = roads.wayTo(new Map([[4, 50]]));
    expect([...field.cost]).toEqual([155, Infinity, 60, Infinity, 50, Infinity]);
    expect(roads.distance(field, { lane: 0, s: 5 })).toBe(150);
    expect(roads.distance(field, { lane: 4, s: 20 })).toBe(30);
    // Just past the goal counts as there; farther past it there is no way back here.
    expect(roads.distance(field, { lane: 4, s: 51 })).toBe(0);
    expect(roads.distance(field, { lane: 4, s: 53 })).toBe(Infinity);
    expect(roads.distance(field, { lane: 1, s: 0 })).toBe(Infinity);
    expect(roads.next(field, 0)).toBe(2);
    expect(roads.next(field, 1)).toBeUndefined();
    expect(roads.next(field, 4)).toBeUndefined();
  });

  it("goes round the loop when the goal lies behind on the same lane", () => {
    // Two lanes of 100 m that lead into each other.
    const loop = graphOf([
      lane(
        [
          [0, 0],
          [0, 100],
        ],
        50,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [3, 100],
          [3, 0],
        ],
        50,
        [0],
        { to: 1 },
      ),
    ]);
    const roads = createRoads(loop);
    const field = roads.wayTo(new Map([[0, 10]]));
    expect(roads.distance(field, { lane: 0, s: 40 })).toBe(60 + 100 + 10);
  });

  it("takes the shorter of two ways, whatever the order of the lanes", () => {
    const line = (length: number, next: number[]) =>
      lane(
        [
          [0, 0],
          [0, length],
        ],
        50,
        next,
        { to: 0 },
      );
    // 0 -> 1 (long) -> 4 and 0 -> 2 -> 3 -> 4 (short in total), goal at the end of 4.
    const roads = createRoads(
      graphOf([line(10, [1, 2]), line(90, [4]), line(20, [3]), line(30, [4]), line(5, [])]),
    );
    const field = roads.wayTo(new Map([[4, 5]]));
    expect([...field.cost]).toEqual([65, 95, 55, 35, 5]);
    expect(roads.next(field, 0)).toBe(2);
    // The lanes that a car can still get to, its own ones included.
    expect([...roads.after([3])].sort()).toEqual([3, 4]);
    expect([...roads.after([1, 2])].sort()).toEqual([1, 2, 3, 4]);
    expect(roads.after([]).size).toBe(0);
  });

  it("lists the lanes ahead and the poses on them", () => {
    const roads = createRoads(junction());
    const field = roads.wayTo(new Map([[4, 50]]));
    const legs = roads.legs(field, { lane: 0, s: 75 }, 60);
    expect(legs).toEqual([
      { lane: 0, start: -75 },
      { lane: 2, start: 20 },
      { lane: 4, start: 30 },
    ]);
    expect(roads.legs(field, { lane: 0, s: 75 }, 20)).toHaveLength(1);
    expect(roads.poseAt(legs, 0)).toMatchObject({ x: -25, z: 0 });
    expect(roads.poseAt(legs, 25).x).toBeCloseTo(0, 9);
    expect(roads.poseAt(legs, 45).x).toBeCloseTo(20, 9);
    // Past the last lane the pose stays at its end.
    expect(roads.poseAt(legs, 500).x).toBeCloseTo(100, 9);
  });

  it("gives the places in a ring round the player", () => {
    const roads = createRoads(straight());
    const places = roads.ring(0, 0, 80, 150);
    expect(places.map(({ at }) => at).sort((a, b) => a - b)).toEqual([90, 105, 120, 135, 150]);
  });
});
