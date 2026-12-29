// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-105: where the garage stands and what fits into it.
import { describe, expect, it } from "vitest";
import {
  DOOR,
  doorBox,
  doorGap,
  FORECOURT,
  GARAGE,
  HOUSE,
  onGarageGround,
  placeAt,
  TANK_IN,
  TANK_OUT,
  tankBox,
  tankPose,
  wallBoxes,
  wayOut,
} from "../../../../src/city/garage/site";
import { tank } from "../../../../src/car/spec";
import { boxContact, type Box } from "../../../../src/cars/collision";

/** The muzzle is so far (m) before the middle of the tank (src/car/tank.ts). */
const MUZZLE = 6.98;
const front = HOUSE.length / 2;
const spot = (along: number, across = 0): Box => ({
  ...{ ...placeAt(along, across), heading: 0 },
  ...{ halfLength: 0.3, halfWidth: 0.3 },
});

describe("REQ-105 the place of the garage", () => {
  it("is that of the design, with the door towards 59.7 degrees", () => {
    expect(placeAt(0, 0)).toEqual({ x: GARAGE.x, z: GARAGE.z });
    expect([GARAGE.x, GARAGE.z]).toEqual([-61.7, -350.1]);
    expect((GARAGE.heading * 180) / Math.PI).toBeCloseTo(59.7, 9);
    expect([HOUSE.length, HOUSE.width, FORECOURT]).toEqual([11, 6.2, 12]);
    const door = placeAt(front, 0);
    expect(door.x).toBeCloseTo(-61.7 + 5.5 * Math.sin(GARAGE.heading), 9);
    expect(door.z).toBeCloseTo(-350.1 + 5.5 * Math.cos(GARAGE.heading), 9);
    // Across grows to the left of who looks out of the door, as the x of a vehicle does.
    const side = placeAt(0, 1);
    expect(side.x - GARAGE.x).toBeCloseTo(Math.cos(GARAGE.heading), 9);
    expect(side.z - GARAGE.z).toBeCloseTo(-Math.sin(GARAGE.heading), 9);
  });

  it("measures the way to the door from its nearest point", () => {
    expect(doorGap(placeAt(front + 5, 0))).toBeCloseTo(5, 9);
    expect(doorGap(placeAt(front + 5, DOOR.width / 2))).toBeCloseTo(5, 9);
    expect(doorGap(placeAt(front, -DOOR.width / 2 - 2))).toBeCloseTo(2, 9);
    expect(doorGap(placeAt(front + 3, DOOR.width / 2 + 4))).toBeCloseTo(5, 9);
  });

  it("holds the whole tank behind the door, and the whole tank stands on the forecourt later", () => {
    const [inside, outside] = [tankBox(TANK_IN), tankBox(TANK_OUT)];
    for (const wall of [...wallBoxes(), doorBox()]) {
      expect(boxContact(inside, wall)).toBeUndefined();
      expect(boxContact(outside, wall)).toBeUndefined();
    }
    expect(TANK_IN + MUZZLE).toBeLessThanOrEqual(front);
    expect(TANK_OUT + MUZZLE).toBeLessThanOrEqual(front + FORECOURT);
    // Somebody can walk between the house and the tank.
    expect(TANK_OUT - tank.length / 2 - front).toBeGreaterThan(0.7);
    expect(DOOR.height).toBeGreaterThan(tank.height);
    expect(tankPose(TANK_OUT)).toEqual({ ...placeAt(TANK_OUT, 0), heading: GARAGE.heading });
  });

  it("has walls all round with only the door between them", () => {
    const all = [...wallBoxes(), doorBox()];
    const hits = (at: Box) => all.some((wall) => boxContact(at, wall) !== undefined);
    for (let across = -3; across <= 3; across += 0.5) {
      expect(hits(spot(front, across)), `front ${across}`).toBe(true);
      expect(hits(spot(-front, across)), `back ${across}`).toBe(true);
    }
    for (let along = -5; along <= 5; along += 0.5)
      for (const side of [-HOUSE.width / 2, HOUSE.width / 2])
        expect(hits(spot(along, side))).toBe(true);
    // The way through the open door is free over its whole width.
    const walls = wallBoxes();
    const way: Box = {
      ...placeAt(front, 0),
      heading: GARAGE.heading,
      halfLength: 1,
      halfWidth: 2.25,
    };
    expect(walls.some((wall) => boxContact(way, wall))).toBe(false);
  });

  it("looks at the rest of the way out of the tank, never at the tank itself or the house", () => {
    for (const along of [TANK_IN, 0, 5, TANK_OUT]) {
      const way = wayOut(along);
      expect(boxContact(way, tankBox(along))).toBeUndefined();
      expect(wallBoxes().some((wall) => boxContact(way, wall))).toBe(false);
      const touches = (at: Box) => boxContact(way, at) !== undefined;
      const nose = along + tank.length / 2;
      expect(touches(spot(nose + 0.4))).toBe(true);
      expect(touches(spot(TANK_OUT + tank.length / 2 + 0.7))).toBe(true);
      expect(touches(spot(nose + 0.4, 2.0))).toBe(true);
      expect(touches(spot(nose + 0.4, 3.0))).toBe(false);
      expect(touches(spot(TANK_OUT + tank.length / 2 + 2))).toBe(false);
    }
  });

  it("knows its ground, where no grass grows", () => {
    const at = (along: number, across: number) => {
      const { x, z } = placeAt(along, across);
      return onGarageGround(x, z);
    };
    expect([at(0, 0), at(-5.4, 3), at(17.4, -3), at(17.6, 0), at(-5.7, 0), at(0, 3.3)]).toEqual([
      ...[true, true, true, false, false, false],
    ]);
  });
});
