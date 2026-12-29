// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-098: the player drives a parked car away, and leaves a car of their own in the street.
import { describe, expect, it } from "vitest";
import { collideCar, createCarCollisionGrid } from "../../../src/car/collision";
import { impactCost } from "../../../src/car/damage";
import { redHatchback } from "../../../src/car/spec";
import type { Box, CarBox } from "../../../src/cars/collision";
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

describe("REQ-098, A-259 the health of a parked car", () => {
  /** Drives into the parked car 0 from behind, and waits until it stands again. */
  function hit(street: Field, kmh: number, steps = 900) {
    const speed = kmh / 3.6;
    const { x, z, heading } = street.parkedCars()[0] as Box;
    const at = (back: number) => ({
      ...{ x: x - Math.sin(heading) * back, z: z - Math.cos(heading) * back },
      ...{ heading, speed, steerAngle: 0 },
    });
    const { obstacle, contact, car } = collideCar(street.grid, at(7), at(2));
    if (!contact) throw new Error("no contact");
    const { mass, width } = redHatchback;
    expect(street.strike(obstacle, contact, { ...car, speed, mass, width })?.parked).toBe(0);
    for (let step = 0; step < steps; step++) street.step(1 / 60);
  }

  it("cannot be taken while it slides after a hit, and can when it stands again", () => {
    const street = field();
    hit(street, 60, 1);
    expect([street.parkedWhole(0), street.parkedWhole(1)]).toEqual([false, true]);
    for (let step = 0; step < 900; step++) street.step(1 / 60);
    expect(street.parkedWhole(0)).toBe(true);
  });

  it("goes down by the sum of its hits: a light one after a hard one repairs nothing", () => {
    const street = field();
    expect(street.parkedHealth(0)).toBe(100);
    hit(street, 90);
    expect(street.parkedHealth(0)).toBe(100 - impactCost(90));
    hit(street, 40);
    expect(street.parkedHealth(0)).toBe(100 - impactCost(90) - impactCost(40));
    expect([street.parkedHealth(0), street.parkedHealth(1)]).toEqual([55, 100]);
    // The list for the picture still has the car once, with its last hit.
    expect(street.breaks).toHaveLength(1);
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
