// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { POLICE } from "../../../src/police/rules";
import {
  approach,
  asideOf,
  bendSpeed,
  brakeSpeed,
  countTurn,
  mustBackOff,
  pursue,
  roll,
  turnSide,
  wrapAngle,
  type Motion,
} from "../../../src/police/steer";

const car: Motion = { x: 0, z: 0, heading: 0, speed: 0 };
const tightest = 1 / POLICE.turnRadius;

describe("the motion of the police car (REQ-051)", () => {
  it("wraps angles and approaches values from both sides", () => {
    expect(wrapAngle(1.5 * Math.PI)).toBeCloseTo(-0.5 * Math.PI, 9);
    expect(wrapAngle(0.5)).toBeCloseTo(0.5, 9);
    expect([approach(0, 5, 2), approach(0, -5, 2), approach(0, 1, 2)]).toEqual([2, -2, 1]);
  });

  it("plans its braking with 70 % of the brakes", () => {
    expect(brakeSpeed(10)).toBeCloseTo(Math.sqrt(2 * 4.9 * 10), 9);
    expect(brakeSpeed(-1)).toBe(0);
    expect(brakeSpeed(0, 6)).toBe(6);
  });

  it("drives 90 km/h on a straight and slows down before a bend", () => {
    expect(bendSpeed(() => 0, 25)).toBe(POLICE.maxSpeed);
    // A right angle within 10 m, 30 m ahead: seen in the pieces from 25 m on.
    const corner = (at: number) => (at > 30 ? Math.PI / 2 : 0);
    const inCorner = Math.sqrt((6 * 10) / (Math.PI / 2));
    expect(bendSpeed(corner, 25)).toBeCloseTo(brakeSpeed(25, inCorner), 9);
    // Too slow to need a look that far.
    expect(bendSpeed(corner, 5)).toBe(POLICE.maxSpeed);
  });

  it("steers on a circle through the target", () => {
    expect(pursue(car, { x: 0, z: 20 }, 25)).toEqual({ speed: 25, curve: 0 });
    const left = pursue(car, { x: 10, z: 10 }, 25);
    expect(left.curve).toBeCloseTo(0.1, 9);
    expect(left.speed).toBeCloseTo(Math.sqrt(60), 9);
    expect(pursue(car, { x: -10, z: 10 }, 25).curve).toBeCloseTo(-0.1, 9);
    expect(pursue(car, { x: 10, z: 10 }, 3).speed).toBe(3);
    expect(pursue(car, { x: 3, z: 1 }, 25).curve).toBeCloseTo(tightest, 9);
    // A target reached needs no steering.
    expect(pursue(car, { x: 0.5, z: 0 }, 2)).toEqual({ speed: 2, curve: 0 });
  });

  it("turns round slowly when the target lies behind", () => {
    expect(pursue(car, { x: 1, z: -30 }, 25)).toEqual({ speed: 4, curve: tightest });
    expect(pursue(car, { x: -1, z: -30 }, 25)).toEqual({ speed: 4, curve: -tightest });
  });

  it("backs off only for a close target aside", () => {
    expect(mustBackOff(car, { x: 8, z: 0 })).toBe(true);
    expect(mustBackOff(car, { x: 9.1, z: 0 })).toBe(false);
    expect(mustBackOff(car, { x: 0, z: 8 })).toBe(false);
    expect(mustBackOff({ ...car, heading: Math.PI }, { x: 0, z: 8 })).toBe(true);
  });

  it("counts turning on the spot in pieces of half a radian, up to half a turn", () => {
    expect(countTurn(0.49, 0)).toBe(0);
    expect(countTurn(0.5, 0)).toBe(0.5);
    expect(countTurn(0.99, 0.5)).toBe(0.5);
    expect(countTurn(1.1, 0.5)).toBe(1.1);
    expect(countTurn(9, 2.5)).toBe(Math.PI);
    // Going round and round does not count for ever.
    expect(countTurn(99, 2.7)).toBe(2.7);
    expect(countTurn(99, Math.PI)).toBe(Math.PI);
  });

  it("gets faster with the engine, slower with the brakes, and never passes the wanted speed", () => {
    expect(roll(car, { speed: 25, curve: 0 }).speed).toBeCloseTo(4.5 / 60, 9);
    expect(roll({ ...car, speed: 20 }, { speed: 5, curve: 0 }).speed).toBeCloseTo(20 - 7 / 60, 9);
    expect(roll({ ...car, speed: 5 }, { speed: -4, curve: 0 }).speed).toBeCloseTo(5 - 7 / 60, 9);
    expect(roll(car, { speed: -4, curve: 0 }).speed).toBeCloseTo(-4.5 / 60, 9);
    expect(roll({ ...car, speed: 5 }, { speed: 5.01, curve: 0 }).speed).toBe(5.01);
    // The gap to a car ahead limits the acceleration.
    expect(roll({ ...car, speed: 5 }, { speed: 25, curve: 0 }, -3).speed).toBeCloseTo(4.95, 9);
    expect(roll({ ...car, speed: 0.01 }, { speed: 25, curve: 0 }, -3).speed).toBe(0);
  });

  it("moves along its curve, in reverse too, and slides when it is too fast for it", () => {
    const ahead = roll({ ...car, speed: 6 }, { speed: 6, curve: 0.1 });
    expect(ahead.heading).toBeCloseTo(0.01, 9);
    expect(ahead.z).toBeCloseTo(0.1 * Math.cos(0.005), 9);
    expect(ahead.x).toBeCloseTo(0.1 * Math.sin(0.005), 9);
    const back = roll({ ...car, speed: -4 }, { speed: -4, curve: 0.1 });
    expect(back.heading).toBeCloseTo(-4 / 600, 9);
    expect(back.z).toBeLessThan(0);
    const fast = roll({ ...car, speed: 25 }, { speed: 25, curve: tightest });
    expect(fast.heading).toBeCloseTo(7.2 / 25 / 60, 9);
    const other = roll({ ...car, speed: 25 }, { speed: 25, curve: -tightest });
    expect(other.heading).toBeCloseTo(-7.2 / 25 / 60, 9);
  });
});

describe("the way round to a place behind the car (REQ-051, A-53)", () => {
  it("measures how far aside a place is", () => {
    const north = { x: 0, z: 0, heading: Math.PI };
    expect(asideOf(north, { x: 0, z: -5 })).toBeCloseTo(0, 9);
    expect(asideOf(north, { x: -5, z: 0 })).toBeCloseTo(Math.PI / 2, 9);
    expect(asideOf(north, { x: 5, z: 0 })).toBeCloseTo(-Math.PI / 2, 9);
  });

  it("begins on the nearer side and keeps it until the place is in front", () => {
    expect(turnSide(2, 0)).toBe(1);
    expect(turnSide(-2, 0)).toBe(-1);
    // The place has changed sides behind the car.
    expect(turnSide(-3, 1)).toBe(1);
    expect(turnSide(3, -1)).toBe(-1);
    expect(turnSide(1.5, 1)).toBe(0);
    expect(turnSide(-1.5, 1)).toBe(0);
  });

  it("steers round the side that it began with", () => {
    const car = { x: 0, z: 0, heading: 0 };
    const behind = { x: -1, z: -20 };
    expect(pursue(car, behind, 20).curve).toBeCloseTo(-1 / POLICE.turnRadius, 9);
    expect(pursue(car, behind, 20, 1).curve).toBeCloseTo(1 / POLICE.turnRadius, 9);
    // In front of the car the side does not count.
    expect(pursue(car, { x: -1, z: 20 }, 20, 1).curve).toBeLessThan(0);
  });
});
