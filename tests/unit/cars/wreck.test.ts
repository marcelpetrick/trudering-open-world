// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  DENT_RADIUS,
  MAX_DENT,
  applyDent,
  dentDepth,
  hazardLit,
  toCarFrame,
  turnToCarFrame,
} from "../../../src/cars/wreck";

/** Three vertices on the x axis: at the dent, half a radius away and one radius away. */
function line() {
  return new Float32Array([0, 0, 0, DENT_RADIUS / 2, 0, 0, DENT_RADIUS, 0, 0]);
}

describe("NPC wreck dents", () => {
  it("scales the dent depth with the impact speed, up to a cap", () => {
    expect(dentDepth(4)).toBeCloseTo(0.1, 12);
    expect(dentDepth(0)).toBe(0);
    expect(dentDepth(-3)).toBe(0);
    expect(dentDepth(100)).toBe(MAX_DENT);
  });

  it("pushes vertices along the impact direction with a smooth falloff", () => {
    const rest = line();
    const offsets = new Float32Array(rest.length);
    applyDent(rest, offsets, { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: -1, depth: 0.2 });
    // At the impact point: the full depth along -z.
    expect(offsets[2]).toBeCloseTo(-0.2, 6);
    expect([offsets[0], offsets[1]]).toEqual([0, 0]);
    // Half a radius away: (1 - 0.25)^2 = 0.5625 of the depth.
    expect(offsets[5]).toBeCloseTo(-0.2 * 0.5625, 6);
    // At the radius and beyond: untouched.
    expect(Array.from(offsets.slice(6))).toEqual([0, 0, 0]);
  });

  it("adds dents up and caps the displacement of each vertex", () => {
    const rest = line();
    const offsets = new Float32Array(rest.length);
    const dent = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: -1, depth: 0.1 };
    applyDent(rest, offsets, dent);
    applyDent(rest, offsets, dent);
    expect(offsets[2]).toBeCloseTo(-0.2, 6);
    expect(offsets[5]).toBeCloseTo(-0.2 * 0.5625, 6);
    for (let i = 0; i < 5; i++) applyDent(rest, offsets, dent);
    expect(offsets[2]).toBeCloseTo(-MAX_DENT, 6);
    // Below the cap a vertex keeps adding up: 7 x 0.05625 = 0.39375 is capped too.
    expect(offsets[5]).toBeCloseTo(-MAX_DENT, 6);
    // A second direction adds as a vector and the cap holds its length.
    applyDent(rest, offsets, { ...dent, dz: 0, dx: 1, depth: 0.3 });
    expect(Math.hypot(offsets[0] ?? 0, offsets[1] ?? 0, offsets[2] ?? 0)).toBeCloseTo(MAX_DENT, 6);
    expect(offsets[0]).toBeGreaterThan(0);
  });

  it("turns world points and directions into the frame of a car", () => {
    // A car facing +x (heading pi/2): its nose points along world +x.
    const pose = { x: 10, z: 5, heading: Math.PI / 2 };
    const [ax, az] = toCarFrame(pose, 12, 5);
    expect(ax).toBeCloseTo(0, 12);
    expect(az).toBeCloseTo(2, 12);
    // Its left (+x in the car frame) is world -z.
    const [bx, bz] = toCarFrame(pose, 10, 4);
    expect(bx).toBeCloseTo(1, 12);
    expect(bz).toBeCloseTo(0, 12);
    const [dx, dz] = turnToCarFrame(Math.PI / 2, -1, 0);
    expect(dx).toBeCloseTo(0, 12);
    expect(dz).toBeCloseTo(-1, 12);
    expect(toCarFrame({ x: 1, z: 2, heading: 0 }, 3, 7)).toEqual([2, 5]);
  });

  it("blinks the hazard lights on and off", () => {
    expect(hazardLit(0)).toBe(true);
    expect(hazardLit(0.3)).toBe(true);
    expect(hazardLit(0.4)).toBe(false);
    expect(hazardLit(0.69)).toBe(false);
    expect(hazardLit(0.71)).toBe(true);
  });
});
