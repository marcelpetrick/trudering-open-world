// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-082: the part of a car under the tracks and the belly of a tank is pressed down, and only
// that part. The picture, the physics and the climbing tank read the same heights.
import { describe, expect, it } from "vitest";
import { tank } from "../../../src/car/spec";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import {
  FLAT_HEIGHT,
  TRACK_FLAT,
  climbOver,
  heightAt,
  heightsLeft,
  newPress,
  pressHeight,
  pressUnder,
  pressed,
  restHeight,
  underTank,
} from "../../../src/cars/press";

const types = CAR_SHAPES.map((shape, variant) => [shape.name, variant, shape] as const);
const car = { x: 0, z: 0, heading: 0 };
/** The tank drives along its nose over the place, from 8 m before it to `end` m behind it. */
function driveOver(press: ReturnType<typeof newPress>, heading: number, aside = 0, end = 8) {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  let highest = 0;
  for (let way = -8; way <= end; way += 0.05) {
    const hull = { x: way * sin + aside * cos, z: way * cos - aside * sin, heading };
    pressUnder(press, car, hull);
    const climb = climbOver(hull, [{ ...car, press }]);
    for (const [side, ahead] of [
      [1.4, 2.45],
      [-1.4, 2.45],
      [1.4, -2.45],
      [-1.4, -2.45],
    ] as const) {
      const [x, z] = [hull.x + ahead * sin + side * cos, hull.z + ahead * cos - side * sin];
      highest = Math.max(highest, climb(x, z));
    }
  }
  return highest;
}

describe("the room under a tank (REQ-082)", () => {
  it("is lowest under the tracks, higher under the belly and open beyond the hull", () => {
    expect(underTank(tank.track / 2, 0)).toBe(TRACK_FLAT);
    expect(underTank(-tank.track / 2, 0)).toBe(TRACK_FLAT);
    expect(underTank(0, 0)).toBeGreaterThan(TRACK_FLAT);
    expect(underTank(0, 0)).toBeLessThan(FLAT_HEIGHT);
    // It rises towards the bow and the stern, so the tank climbs on a car.
    expect(underTank(1.4, 2.45)).toBeGreaterThan(2 * TRACK_FLAT);
    expect(underTank(1.4, -2.45)).toBe(underTank(1.4, 2.45));
    expect(underTank(1.4, 3.8)).toBeGreaterThan(underTank(1.4, 2.45));
    expect(underTank(0, tank.length / 2 + 0.01)).toBe(Infinity);
    expect(underTank(tank.width / 2 + 0.01, 0)).toBe(Infinity);
  });
});

describe("the share of its height that a vehicle has left (REQ-103)", () => {
  const BUS = 11;
  /** The tank stands across the whole width, its middle so far (m) ahead of that of the vehicle. */
  const under = (ahead: number) => {
    const press = newPress(BUS);
    pressUnder(press, car, { x: 0, z: ahead, heading: 0 });
    return heightsLeft(press);
  };

  it("is all of it before a tank comes", () => {
    expect(heightsLeft(newPress(BUS))).toEqual([1, 1, 1, 1]);
  });

  it("is little at the end under the tank, and all of it at the other one", () => {
    const [front, back] = [under(5), under(-5)];
    expect([front[0], back[3]]).toEqual([1, 1]);
    for (const share of [front[3], back[0]]) {
      expect(share).toBeGreaterThan(0.05);
      expect(share).toBeLessThan(0.25);
    }
    expect(front[2]).toBeLessThan(1);
    expect(back[1]).toBeCloseTo(front[2], 6);
  });
});

describe("a car that a tank presses (REQ-082)", () => {
  it.each(types)("%s: whole, it has the height of its bonnet and its roof", (_, variant, shape) => {
    const press = newPress(variant);
    expect(pressHeight(press)).toBeCloseTo(shape.height, 6);
    expect(pressed(press)).toBe(0);
    const middle = (shape.roofRear + shape.roofFront) / 2;
    expect(heightAt(press, 0, middle)).toBeCloseTo(shape.height, 1);
    expect(restHeight(shape, shape.length / 2)).toBeLessThan(shape.height);
  });

  it.each(types)("%s: is flat all over after the tank has crossed it", (_, variant, shape) => {
    for (const heading of [0, Math.PI / 2, 0.6]) {
      // Beside its first way too: a car that lies across is longer than the tank is wide.
      const press = newPress(variant);
      for (const aside of [0, 1.4, -1.4]) driveOver(press, heading, aside);
      expect(pressHeight(press)).toBeLessThan(FLAT_HEIGHT);
      expect(pressed(press)).toBeGreaterThan(0.9);
      expect(shape.height).toBeGreaterThan(2 * FLAT_HEIGHT);
    }
  });

  it("only the bonnet is flat when the tank stops on the bonnet", () => {
    const press = newPress(1);
    const [bonnet, roof] = [heightAt(press, 0, 2), heightAt(press, 0, -0.3)];
    // It comes from the front, and its bow has not reached the roof.
    driveOver(press, Math.PI, 0, -4);
    expect(heightAt(press, 0, 2)).toBeLessThan(bonnet - 0.1);
    expect(heightAt(press, 0, -0.3)).toBe(roof);
    expect(pressed(press)).toBeGreaterThan(0);
    expect(pressed(press)).toBeLessThan(0.5);
  });

  it("a track beside the middle presses one side of the car", () => {
    const press = newPress(1);
    driveOver(press, 0, 2.2);
    expect(heightAt(press, 0.8, -0.3)).toBeLessThan(0.3);
    expect(heightAt(press, -0.8, -0.3)).toBeCloseTo(1.42, 6);
  });

  it("the sheet beside a pressed place is pulled down with it, less and less", () => {
    const press = newPress(1);
    driveOver(press, 0, 2.2);
    const [track, near, far] = [0.8, 0, -0.8].map((x) => heightAt(press, x, -0.3));
    expect(track).toBeLessThan(0.3);
    expect(near).toBeGreaterThan(0.4);
    expect(near).toBeLessThan(1.1);
    expect(far).toBeCloseTo(1.42, 6);
    // A strip of 0.4 m beside the hull does not stand up like a wall.
    const strip = newPress(1);
    driveOver(strip, 0, 1.4);
    expect(heightAt(strip, -0.85, -0.3)).toBeLessThan(1.05);
  });

  it("a car beside the tank stays as it is, and is not drawn again", () => {
    const press = newPress(0);
    expect(pressUnder(press, car, { x: 6, z: 0, heading: 0 })).toBe(false);
    expect([press.version, pressed(press)]).toEqual([0, 0]);
    expect(pressUnder(press, car, { x: 0, z: 0, heading: 0 })).toBe(true);
    expect(press.version).toBe(1);
    // The tank stands still: nothing changes any more.
    expect(pressUnder(press, car, { x: 0, z: 0, heading: 0 })).toBe(false);
    expect(press.version).toBe(1);
  });
});

describe("the tank on top of a car (REQ-082)", () => {
  it.each([
    ["along the car", 0, 0],
    ["over one side", 0, 1.4],
    ["across the car", Math.PI / 2, 0],
  ])("climbs up and comes down again, %s", (_, heading, aside) => {
    const press = newPress(1);
    const climb = driveOver(press, heading, aside);
    expect(climb).toBeGreaterThan(0.2);
    expect(climb).toBeLessThan(0.8);
    // Behind the car it stands on the road.
    const over = climbOver({ x: 0, z: 20, heading: 0 }, [{ ...car, press }]);
    expect(over(1.4, 22.45)).toBe(0);
  });

  it("stands on the road where no car is", () => {
    expect(climbOver(car, [])(1.4, 2.45)).toBe(0);
  });
});
