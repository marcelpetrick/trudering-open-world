// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, test } from "vitest";
import { GRAVITY, stepDebris, type Debris } from "../../../src/fx/debris";

const piece: Debris = { x: 0, y: 2, z: 0, vx: 1, vy: 3, vz: 0, spin: 4, angle: 0 };
const flat = () => 0;

describe("debris", () => {
  test("flies on a gravity arc and spins", () => {
    expect(GRAVITY).toBe(9.81);
    const next = stepDebris(piece, 0.1, flat);
    expect(next.vy).toBeCloseTo(3 - 0.981, 12);
    expect(next.y).toBeCloseTo(2 + 0.1 * (3 - 0.981), 12);
    expect(next.x).toBeCloseTo(0.1, 12);
    expect(next.angle).toBeCloseTo(0.4, 12);
  });

  test("bounces off the ground, loses speed and comes to rest on it", () => {
    let current = { ...piece, y: 0.05, vy: -5 };
    current = stepDebris(current, 0.02, flat);
    expect(current.y).toBe(0);
    expect(current.vy).toBeCloseTo(0.3 * (5 + GRAVITY * 0.02), 12);
    expect(current.vx).toBeCloseTo(0.6, 12);
    for (let tick = 0; tick < 600; tick++) current = stepDebris(current, 1 / 60, flat);
    expect(current).toMatchObject({ y: 0, vx: 0, vy: 0, vz: 0, spin: 0 });
  });

  test("lands on the ground under the spot where it comes down, also on a slope", () => {
    // The ground rises 0.5 m per metre towards +x; the piece starts 1 m above it at x = 0.
    const slope = (x: number) => 0.5 * x;
    let current: Debris = { ...piece, x: 0, y: 1, vx: 3, vy: 0, vz: 0 };
    for (let tick = 0; tick < 600; tick++) current = stepDebris(current, 1 / 60, slope);
    expect(current).toMatchObject({ vx: 0, vy: 0, vz: 0, spin: 0 });
    expect(current.x).toBeGreaterThan(0.5);
    expect(current.y).toBeCloseTo(slope(current.x), 12);
  });
});
