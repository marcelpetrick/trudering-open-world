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

  it("is on the side of the vehicle that no fence closes, or nowhere (CR-09)", () => {
    const vehicle = { car, spec: redHatchback };
    const all = { walker, vehicle, cars, free: everywhere };
    expect(arrestSetting({ ...all, reaches: (x) => x < 10 })?.figure.x).toBeLessThan(9);
    expect(arrestSetting({ ...all, reaches: () => false })).toBeUndefined();
    // On foot they stand where they are: nothing is between.
    const foot = arrestSetting({ ...all, vehicle: undefined, reaches: () => false });
    expect(foot?.figure).toEqual(walker);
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

  describe("with an officer at the hull who pulls the figure out (REQ-095)", () => {
    /** Beside the left side of a tank that faces +z. */
    const at = { x: 10 + tank.width / 2 + 0.45, z: 20.6, heading: -Math.PI / 2 };
    const vehicle = { car, spec: tank };
    const outside = { at, car: 0, pulls: true };
    const settingAt = (free: (x: number, z: number) => boolean, more = outside) =>
      arrestSetting({ walker, vehicle, cars, free, outside: more });

    it("is 0.85 m beside them, and the figure still comes from the top", () => {
      const setting = settingAt(everywhere);
      expect(setting?.outside).toBe(outside);
      expect(setting?.from?.height).toBe(SEAT.tank);
      const { x, z, heading } = setting?.figure ?? walker;
      expect(Math.hypot(x - at.x, z - at.z)).toBeCloseTo(0.85, 9);
      // Farther from the hull than they are, so they do not stand in the way of the camera only.
      expect(x).toBeGreaterThan(at.x);
      expect(heading).toBeCloseTo(Math.atan2(x - 10, z - 20), 9);
    });

    it("is on another side of them when the first one is blocked, at each end of the tank too", () => {
      expect(settingAt((_, z) => z < at.z)?.figure.z).toBeLessThan(at.z);
      const rear = { x: 10, z: 20 - tank.length / 2 - 0.45, heading: 0 };
      const behind = settingAt(everywhere, { ...outside, at: rear })?.figure;
      expect(behind?.z).toBeLessThan(rear.z);
    });

    it("is where the driver gets out when there is no room beside them, or when nobody pulls", () => {
      const usual = settingAt(everywhere, { ...outside, pulls: false })?.figure;
      expect(usual).toEqual(arrestSetting({ walker, vehicle, cars, free: everywhere })?.figure);
      // Only the other side is free.
      const other = settingAt((x) => x < 10)?.figure;
      expect(other?.x).toBeLessThan(10 - tank.width / 2);
    });

    it("keeps the officer also when the player stands on foot", () => {
      const setting = arrestSetting({
        ...{ walker, cars, free: everywhere, vehicle: undefined },
        outside: { ...outside, pulls: false },
      });
      expect(setting).toMatchObject({ figure: walker, outside: { car: 0 } });
    });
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
