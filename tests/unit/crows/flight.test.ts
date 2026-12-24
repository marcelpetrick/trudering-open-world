// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  approach,
  ARRIVED,
  circleSpot,
  CRUISE,
  flockPull,
  fly,
  turnTo,
  type Flyer,
  type Spot3,
  type Touch,
} from "../../../src/crows/flight";

const DT = 1 / 60;
const crow = (part: Partial<Flyer> = {}): Flyer => ({
  ...{ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, pitch: 0, roll: 0 },
  ...part,
});
const free: Touch = () => undefined;

/** A trunk of 0.4 m, 12 m high, at x = 0 and z = 20. */
const trunk: Touch = (x, y, z, radius) => {
  const out = Math.hypot(x, z - 20);
  const depth = radius + 0.4 - out;
  if (y > 12 || depth <= 0) return undefined;
  return { depth, nx: x / out, ny: 0, nz: (z - 20) / out };
};

function flyTo(me: Flyer, goal: Spot3, touch: Touch, each: () => void = () => undefined) {
  for (let step = 1; step < 1800; step++) {
    fly(me, approach(me, goal), goal, [me], touch, DT);
    each();
    if (Math.hypot(me.x - goal.x, me.y - goal.y, me.z - goal.z) < ARRIVED) return step * DT;
  }
  throw new Error("it never arrived");
}

describe("the flight of a crow (REQ-070)", () => {
  it("turns the short way round", () => {
    expect(turnTo(3, -3)).toBeCloseTo(2 * Math.PI - 6);
    expect(turnTo(-3, 3)).toBeCloseTo(6 - 2 * Math.PI);
    expect(turnTo(1, 1.5)).toBeCloseTo(0.5);
  });

  it("comes down along a slope and never from more than 14 m above the place", () => {
    const goal = { x: 0, y: 5, z: 0 };
    expect(approach({ x: 10, y: 0, z: 0 }, goal)).toEqual({ x: 0, y: 9, z: 0 });
    expect(approach({ x: 100, y: 0, z: 0 }, goal).y).toBe(19);
    expect(approach({ x: 0, y: 9, z: 0 }, goal)).toEqual(goal);
  });

  it("circles at its own radius, angle and height", () => {
    const spot = circleSpot({ x: 1, y: 2, z: 3 }, 30, Math.PI / 2, 15);
    expect(spot.x).toBeCloseTo(31);
    expect(spot.y).toBe(17);
    expect(spot.z).toBeCloseTo(3);
  });

  it("gets to its goal in good time, slows down there and looks along its way", () => {
    const me = crow();
    let fastest = 0;
    const seconds = flyTo(me, { x: 30, y: 2.5, z: 40 }, free, () => {
      fastest = Math.max(fastest, Math.hypot(me.vx, me.vy, me.vz));
    });
    expect(seconds).toBeGreaterThan(50 / CRUISE);
    expect(seconds).toBeLessThan(12);
    expect(fastest).toBeLessThan(CRUISE + 0.5);
    expect(Math.hypot(me.vx, me.vy, me.vz)).toBeLessThan(2.6);
    expect(me.heading).toBeCloseTo(Math.atan2(30, 40), 1);
  });

  it("banks into a turn and lifts its bill when it climbs", () => {
    const me = crow({ vz: 6 });
    // The left side is +x: a turn to the left lowers the left wing.
    for (let step = 0; step < 20; step++) fly(me, { x: 40, y: 0, z: 0 }, undefined, [], free, DT);
    expect(me.roll).toBeLessThan(-0.1);
    const up = crow({ vz: 3 });
    for (let step = 0; step < 40; step++) fly(up, { x: 0, y: 40, z: 9 }, undefined, [], free, DT);
    expect(up.pitch).toBeGreaterThan(0.3);
  });

  it("keeps its heading while it has no speed over the ground", () => {
    const me = crow({ heading: 1 });
    fly(me, { x: 0, y: 5, z: 0 }, undefined, [], free, DT);
    expect(me.heading).toBe(1);
  });

  it("flies round a trunk in its way", () => {
    let nearest = Infinity;
    const me = crow({ y: 6, x: 0.05 });
    flyTo(me, { x: 0, y: 3, z: 45 }, trunk, () => {
      if (me.y < 12) nearest = Math.min(nearest, Math.hypot(me.x, me.z - 20));
    });
    expect(nearest).toBeGreaterThan(0.6);
    // Without the look ahead it goes straight through.
    const blind = crow({ y: 6, x: 0.05 });
    nearest = Infinity;
    flyTo(blind, { x: 0, y: 3, z: 45 }, free, () => {
      if (blind.y < 12) nearest = Math.min(nearest, Math.hypot(blind.x, blind.z - 20));
    });
    expect(nearest).toBeLessThan(0.2);
  });

  it("keeps apart from close neighbours and goes along with the others", () => {
    const me = crow({ vx: 5 });
    expect(flockPull(me, [me])).toEqual([0, 0, 0]);
    expect(flockPull(me, [crow({ x: 12 })])).toEqual([0, 0, 0]);
    const [away] = flockPull(me, [crow({ x: 1 })]);
    expect(away).toBeCloseTo(-3);
    const along = flockPull(me, [crow({ x: 5, vx: 5, vy: 2, vz: 1 })]);
    expect(along[0]).toBeCloseTo(0);
    expect(along[1]).toBeCloseTo(0.08);
    expect(along[2]).toBeCloseTo(0.04);
    // Two crows in one place have no way out of each other, but nothing breaks.
    expect(flockPull(me, [crow()])).toEqual([0, 0, 0]);
  });
});
