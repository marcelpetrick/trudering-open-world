// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-098: the player drives a parked car away, and leaves a car of their own in the street.
import { describe, expect, it } from "vitest";
import { collideCar, createCarCollisionGrid } from "../../../src/car/collision";
import { redHatchback } from "../../../src/car/spec";
import type { CarBox } from "../../../src/cars/collision";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife, type OrientedSite } from "../../../src/street/furniture";
import { withParkedCars } from "../../../src/street/parkedCars";

const sites: readonly OrientedSite[] = [
  [0, 20, 0],
  [30, 20, 0],
];
const field = () =>
  createBreakables({
    grid: withParkedCars(createCarCollisionGrid([]), sites),
    street: { ...emptyStreetLife(), parkedCars: [...sites] },
    trees: [],
    groundAt: () => 0,
  });
type Field = ReturnType<typeof field>;
const solids = ({ grid }: Field) => new Set([...grid.cells.values()].flat()).size;

describe("REQ-098 a parked car that the player takes", () => {
  it("leaves its place free, and the other one stands", () => {
    const street = field();
    const before = solids(street);
    expect([street.parkedWhole(0), street.standingCars().length]).toEqual([true, 2]);
    street.takeParked(0);
    expect([street.parkedWhole(0), street.parkedWhole(1)]).toEqual([false, true]);
    expect(street.standingCars()).toMatchObject([{ x: 30, z: 20 }]);
    expect(solids(street)).toBe(before - 1);
  });
});

describe("REQ-098 a car that the player has left", () => {
  const box: CarBox = { x: 60, z: 0, heading: 0.3, halfLength: 2, halfWidth: 0.9, height: 1.4 };

  it("is solid for cars and people, and on the way of the traffic, until it goes", () => {
    const street = field();
    const before = solids(street);
    const clear = street.standVehicle(box);
    expect(solids(street)).toBe(before + 1);
    expect(street.standingCars()).toContain(box);
    expect(street.lying()).toContainEqual(expect.objectContaining({ x: 60, z: 0, heading: 0.3 }));
    clear();
    clear();
    expect(solids(street)).toBe(before);
    expect(street.standingCars()).toHaveLength(2);
    expect(street.lying()).toEqual([]);
  });

  it("holds a hard hit: it does not break like a fence", () => {
    const street = field();
    street.standVehicle({ ...box, heading: 0 });
    const { mass, width } = redHatchback;
    const speed = 100 / 3.6;
    const from = { x: 60, z: -8, heading: 0, speed, steerAngle: 0 };
    const { obstacle, contact, car } = collideCar(street.grid, from, { ...from, z: 1 });
    if (!contact) throw new Error("no contact");
    expect(street.strike(obstacle, contact, { ...car, speed, mass, width })).toBeUndefined();
    expect([street.breaks, street.standingCars().length]).toEqual([[], 3]);
    expect(collideCar(street.grid, from, { ...from, z: 1 }).contact).toBeDefined();
  });
});
