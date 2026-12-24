// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: where the figure gets out, and where an officer has room.
import { describe, expect, it } from "vitest";
import { redHatchback, tank } from "../../../src/car/spec";
import { arrestRoom, arrestSetting, SEAT } from "../../../src/police/arrestPlace";

const cars = [{ x: 0, z: 9, heading: 0 }];
const everywhere = () => true;
const car = { x: 10, z: 20, heading: 0 };
const walker = { x: 1, z: 2, heading: 3 };

describe("the setting of the arrest scene (REQ-061)", () => {
  it("is where the player stands when they are on foot", () => {
    const setting = arrestSetting({ walker, vehicle: undefined, cars, free: everywhere });
    expect(setting).toEqual({ figure: walker, cars, free: everywhere });
  });

  it("is beside the driver's door, the figure turned away from the vehicle", () => {
    const vehicle = { car, spec: redHatchback };
    const setting = arrestSetting({ walker, vehicle, cars, free: everywhere });
    expect(setting?.figure.x).toBeGreaterThan(10 + redHatchback.width / 2 + 0.3);
    expect(setting?.figure.heading).toBeCloseTo(Math.PI / 2, 0);
    expect(setting?.from).toEqual({ x: 10.35, z: 20, height: SEAT.car });
    // The driver's side is blocked: the other side is taken.
    const right = arrestSetting({ walker, vehicle, cars, free: (x) => x < 10 });
    expect(right?.figure.x).toBeLessThan(10 - redHatchback.width / 2 - 0.3);
    expect(right?.figure.heading).toBeLessThan(0);
  });

  it("lets the figure jump from the top of a tank", () => {
    const setting = arrestSetting({
      ...{ walker, cars, free: everywhere },
      vehicle: { car: { ...car, heading: Math.PI / 2 }, spec: tank },
    });
    expect(setting?.from).toEqual({
      x: 10,
      z: expect.closeTo(19.65, 9) as number,
      height: SEAT.tank,
    });
    expect(SEAT.tank).toBeGreaterThan(2);
  });

  it("is undefined when all sides of the vehicle are blocked", () => {
    const vehicle = { car, spec: redHatchback };
    expect(arrestSetting({ walker, vehicle, cars, free: () => false })).toBeUndefined();
  });
});

describe("the room around the scene (REQ-061)", () => {
  it("is free away from walls and vehicles, with the margin on top of an officer's width", () => {
    let boxes = [{ x: 0, z: 0, heading: 0, halfLength: 2, halfWidth: 1 }];
    const room = arrestRoom(
      (x, _z, radius) => x - radius > -5,
      () => boxes,
    );
    room.refresh();
    expect(room.free(1.25, 0, 0)).toBe(false);
    expect(room.free(1.35, 0, 0)).toBe(true);
    expect(room.free(1.35, 0, 0.1)).toBe(false);
    expect(room.free(-4.65, 0, 0)).toBe(true);
    expect(room.free(-4.65, 0, 0.1)).toBe(false);
    // The cars are looked at once per step.
    boxes = [];
    expect(room.free(0, 0, 0)).toBe(false);
    room.refresh();
    expect(room.free(0, 0, 0)).toBe(true);
  });
});
