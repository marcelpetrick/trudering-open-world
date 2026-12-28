// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: the camera of the arrest scene shows both sides and stays out of walls and vehicles.
import { describe, expect, it } from "vitest";
import { pickView, VIEW } from "../../../src/police/arrestView";

const figure = { x: 10, y: 5, z: -20 };
const base = {
  figure,
  police: { x: 10, z: -10 },
  camera: { x: 20, z: -20 },
  vehicles: [],
  solid: () => false,
};
const angle = (eye: { x: number; z: number }) => Math.atan2(eye.x - figure.x, eye.z - figure.z);
const flat = (eye: { x: number; z: number }) => Math.hypot(eye.x - figure.x, eye.z - figure.z);

describe("the view of the arrest scene (REQ-061)", () => {
  it("looks from the side, so that figure and police car are both seen, on the side of the camera", () => {
    const { eye, target } = pickView(base);
    // It looks a little towards the police car.
    expect(target).toMatchObject({ x: 10, y: 5 + VIEW.target });
    expect(target.z).toBeCloseTo(-20 + VIEW.shift, 9);
    expect(pickView({ ...base, police: { x: 10, z: -19 } }).target.z).toBeCloseTo(-19.7, 9);
    expect(flat(eye)).toBeCloseTo(VIEW.distances[0], 9);
    expect(eye.y).toBeGreaterThan(6.8);
    // The police car lies at the angle 0; the camera stood at 90 degrees.
    expect(angle(eye)).toBeGreaterThan(Math.PI / 4);
    expect(angle(eye)).toBeLessThan((3 * Math.PI) / 4);
    const other = pickView({ ...base, camera: { x: 0, z: -20 } });
    expect(angle(other.eye)).toBeLessThan(-Math.PI / 4);
  });

  it("goes to the free side when a wall stands on the other one", () => {
    const { eye } = pickView({ ...base, solid: (x) => x > 12 });
    expect(eye.x).toBeLessThan(12);
    expect(flat(eye)).toBeCloseTo(VIEW.distances[0], 9);
  });

  it("comes closer in a narrow yard", () => {
    const solid = (x: number, _y: number, z: number) =>
      Math.hypot(x - figure.x, z - figure.z) > 4.3;
    const { eye } = pickView({ ...base, solid });
    expect(flat(eye)).toBeCloseTo(4.2, 9);
  });

  it("does not look through a high vehicle, but over a low police car", () => {
    const beside = { x: 12.2, z: -20, heading: 0, halfLength: 3.5, halfWidth: 1.2 };
    const tank = pickView({ ...base, vehicles: [{ ...beside, height: 2.8 }] });
    expect(tank.eye.x).toBeLessThan(10);
    const flatCar = pickView({ ...base, vehicles: [{ ...beside, height: 0.3 }] });
    expect(flatCar.eye.x).toBeGreaterThan(10);
  });

  it("shows the figure down to its feet, not over the roof of a car beside it, if a side is free", () => {
    const car = { x: 13.7, z: -20, heading: 0, halfLength: 2.05, halfWidth: 0.9, height: 1.4 };
    // The straight side view would lead over the roof; this one passes the bonnet.
    expect(Math.abs(pickView({ ...base, vehicles: [car] }).eye.z + 20)).toBeGreaterThan(3);
    // Walls on all the other sides: over the roof is better than from above.
    const solid = (x: number, _y: number, z: number) => x < 9 || Math.abs(z + 20) > 2;
    const over = pickView({ ...base, vehicles: [car], solid }).eye;
    expect(over.x).toBeGreaterThan(11);
    expect(over.y).toBeLessThan(5 + VIEW.above - 1);
  });

  it("does not hang over a vehicle or close behind one, if another place is free", () => {
    // Low enough to look over it down to the feet, but it would fill the picture.
    const car = { x: 15.6, z: -20, heading: 0, halfLength: 2.05, halfWidth: 0.9, height: 0.2 };
    const flatCar = pickView({ ...base, vehicles: [car] }).eye;
    const gap = Math.hypot(
      Math.max(0, Math.abs(flatCar.x - car.x) - car.halfWidth),
      Math.max(0, Math.abs(flatCar.z - car.z) - car.halfLength),
    );
    expect(gap).toBeGreaterThanOrEqual(VIEW.beside);
    expect(flatCar.x).toBeGreaterThan(10);
    const solid = (x: number, _y: number, z: number) => x < 9 || Math.abs(z + 20) > 2;
    const over = pickView({ ...base, vehicles: [{ ...car, x: 14.3 }], solid }).eye;
    expect(over.x).toBeGreaterThan(12);
  });

  it("keeps away from leaves, if another side is free", () => {
    // A crown beside the best side: the line of sight passes it, but its leaves fill the picture.
    const best = pickView(base).eye;
    const crown = { x: best.x + 1.2, y: best.y, z: best.z };
    const solid = (x: number, y: number, z: number, room = 0.3) =>
      Math.hypot(x - crown.x, y - crown.y, z - crown.z) < room + 0.5;
    const { eye } = pickView({ ...base, solid });
    expect(solid(best.x, best.y, best.z)).toBe(false);
    expect(VIEW.leaves).toBe(1);
    expect(solid(eye.x, eye.y, eye.z, 1)).toBe(false);
    expect(flat(eye)).toBeCloseTo(VIEW.distances[0], 9);
    // With leaves on every side the old rules hold.
    const { eye: tight } = pickView({ ...base, solid: (_x, _y, _z, room = 0.3) => room > 0.5 });
    expect(tight).toEqual(best);
  });

  it("looks from above when no side is free", () => {
    const { eye } = pickView({ ...base, solid: () => true });
    expect(eye.y).toBe(5 + VIEW.above);
    expect(flat(eye)).toBeCloseTo(1.5, 9);
  });
});
