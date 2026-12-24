// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: what the car cannot reach in this tick costs next to nothing.
import { afterEach, describe, expect, it, vi } from "vitest";
import { collideCar, createCarCollisionGrid, type CollisionRing } from "../../../src/car/collision";

/** Square houses of 2 m, five metres beside the car and farther, in the same cells as its way. */
const houses = Array.from({ length: 40 }, (_, i): CollisionRing => {
  const [x, z] = [5 + (i % 4) * 2.5, Math.floor(i / 4) * 2.5 - 12];
  return [
    [x, z],
    [x + 2, z],
    [x + 2, z + 2],
    [x, z + 2],
  ];
});
const from = { x: 0, z: 0, heading: 0, speed: 30, steerAngle: 0 };

afterEach(() => vi.restoreAllMocks());

describe("work of a car tick (REQ-073)", () => {
  it("measures no distance to things out of reach", () => {
    const grid = createCarCollisionGrid(houses, [{ x: -6, z: 1, radius: 0.25 }]);
    const measured = vi.spyOn(Math, "hypot");
    const to = { ...from, z: 0.5 };
    expect(collideCar(grid, from, to).car).toBe(to);
    // The size of the car and the length of the move.
    expect(measured.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it("looks for the way out of a house once per hit, not in every step towards the wall", () => {
    // A front of 60 teeth, 2 m apart: a house of about 120 triangles.
    const front: [number, number][] = [];
    for (let i = 0; i < 60; i++) front.push([i * 2 - 60, 2], [i * 2 - 59, 2.2]);
    const grid = createCarCollisionGrid([[...front, [60, 2], [60, 12], [-60, 12]]]);
    const measured = vi.spyOn(Math, "hypot");
    const compared = vi.spyOn(Math, "abs");
    const { contact } = collideCar(grid, { ...from, z: -0.2 }, { ...from, z: 0.3 });
    expect(contact?.kind).toBe("building");
    // One look for the way out measures the six edges around each of the 120 triangles, 720 in all.
    // The approach adds the corners against the few triangles near the box, about 1,700.
    expect(measured.mock.calls.length).toBeLessThan(5 * 120 * 6);
    // One edge against every other triangle takes about 120 x 6 comparisons; only few edges need it.
    expect(compared.mock.calls.length).toBeLessThan(60 * 120 * 6);
  });

  it("builds the shape around a triangle only when the box reaches it", () => {
    // One long building of 40 parts: its outline contains the car, its walls are far away.
    const comb: [number, number][] = [[-30, -4]];
    for (let i = 0; i < 20; i++) comb.push([-30 + i * 3, 30], [-28 + i * 3, 30], [-28 + i * 3, 28]);
    comb.push([40, 28], [40, -4], [39, -4], [39, 27], [-29, 27], [-29, -4]);
    const grid = createCarCollisionGrid([comb.reverse()]);
    const measured = vi.spyOn(Math, "hypot");
    const to = { ...from, z: 0.5 };
    expect(collideCar(grid, from, to).car).toBe(to);
    expect(measured.mock.calls.length).toBeLessThanOrEqual(2);
  });
});
