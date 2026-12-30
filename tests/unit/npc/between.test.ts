// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: where the cars, the people and the wrecks are drawn between two steps.
import { describe, expect, it } from "vitest";
import { createBody, type Body } from "../../../src/cars/flight";
import { createBetween, createBodiesBetween } from "../../../src/npc/between";

describe("REQ-104 somebody on the ground between two steps", () => {
  const from = { x: 1, z: 2, heading: 0.2, phase: 6.2 };
  const to = { x: 1.4, z: 1, heading: 0.6, phase: 0.1 };
  function moved() {
    const between = createBetween();
    between.begin();
    between.keep(7, from);
    return between;
  }

  it("is drawn on the way from the step before to the last one", () => {
    const between = moved();
    const drawn = (share: number) => {
      const now = { ...to };
      between.blend(7, now, share);
      return now;
    };
    expect(drawn(1)).toEqual(to);
    expect(drawn(0)).toEqual({ ...from, phase: from.phase });
    const half = drawn(0.5);
    expect([half.x, half.z, half.heading]).toEqual([1.2, 1.5, 0.4]);
    // The steps go on over the end of the circle.
    expect(half.phase).toBeCloseTo((6.2 + 0.1 + 2 * Math.PI) / 2, 9);
  });

  it("turns the shorter way round, to both sides", () => {
    const between = createBetween();
    const turn = (before: number, now: number) => {
      between.begin();
      between.keep(1, { x: 0, z: 0, heading: before });
      const pose = { x: 0, z: 0, heading: now };
      between.blend(1, pose, 0.5);
      return pose.heading;
    };
    expect(turn(3, -3)).toBeCloseTo(Math.PI, 9);
    expect(turn(-3, 3)).toBeCloseTo(-Math.PI, 9);
    expect(turn(1, 2)).toBe(1.5);
  });

  it("stays where it is when it is new or was put somewhere else", () => {
    const between = moved();
    const [stranger, put] = [{ ...to }, { ...to, x: 4 }];
    between.blend(8, stranger, 0);
    between.blend(7, put, 0);
    expect([stranger, put]).toEqual([to, { ...to, x: 4 }]);
  });

  it("is forgotten one step after it has gone, also when its number comes back", () => {
    const between = moved();
    between.begin();
    const now = { ...to };
    between.blend(7, now, 0);
    expect(now).toEqual(to);
    between.begin();
    between.keep(7, to);
    const next = { ...from };
    between.blend(7, next, 0);
    expect(next.x).toBe(to.x);
  });
});

describe("REQ-104 a body between two steps", () => {
  const SHAPE = { length: 4.5, width: 1.8, height: 1.45, mass: 1500 };
  const body = (change: Partial<Body>): Body => ({
    ...createBody({ x: 0, z: 0, heading: 0, speed: 0 }, SHAPE, 0),
    ...{ x: 0, y: 1, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
    ...change,
  });

  it("moves and turns half of the way", () => {
    const between = createBodiesBetween();
    const [sin, cos] = [Math.sin(0.2), Math.cos(0.2)];
    between.keep([{ id: 3, body: body({}) }]);
    const now = body({ x: 1, y: 2, z: -1, qy: sin, qw: cos });
    expect(between.at(3, now, 1)).toBe(now);
    const drawn = between.at(3, now, 0.5);
    expect([drawn.x, drawn.y, drawn.z]).toEqual([0.5, 1.5, -0.5]);
    expect(drawn.qy).toBeCloseTo(Math.sin(0.1), 9);
    expect(drawn.qw).toBeCloseTo(Math.cos(0.1), 9);
    // The same turn with the other sign: the way is as short.
    const other = between.at(3, body({ x: 1, y: 2, z: -1, qy: -sin, qw: -cos }), 0.5);
    expect(other.qy).toBeCloseTo(-Math.sin(0.1), 9);
    expect(other.qw).toBeCloseTo(-Math.cos(0.1), 9);
    // The body of the simulation stays as it is.
    expect(now.x).toBe(1);
  });

  it("is the same one when it is new or was put somewhere else", () => {
    const between = createBodiesBetween();
    const now = body({ x: 1 });
    expect(between.at(3, now, 0)).toBe(now);
    between.keep([{ id: 3, body: body({ x: 9 }) }]);
    expect(between.at(3, now, 0)).toBe(now);
  });
});
