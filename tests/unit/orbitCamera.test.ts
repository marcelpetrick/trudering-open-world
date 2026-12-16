// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  MAX_DISTANCE,
  MIN_DISTANCE,
  cameraPosition,
  orbitDrag,
  orbitTurn,
  orbitZoom,
  type Orbit,
} from "../../src/game/orbitCamera";

const orbit: Orbit = { yaw: 0, pitch: 0.3, distance: 6 };

describe("orbitDrag", () => {
  it("turns the yaw with horizontal and the pitch with vertical movement", () => {
    const next = orbitDrag(orbit, 100, 40);
    expect(next.yaw).toBeCloseTo(-0.5, 10);
    expect(next.pitch).toBeCloseTo(0.5, 10);
    expect(next.distance).toBe(6);
  });
  it("keeps the pitch between the limits", () => {
    expect(orbitDrag(orbit, 0, 10_000).pitch).toBe(1.35);
    expect(orbitDrag(orbit, 0, -10_000).pitch).toBe(-0.35);
  });
});

describe("orbitZoom", () => {
  it("zooms in and out smoothly", () => {
    expect(orbitZoom(orbit, -100).distance).toBeCloseTo(6 * Math.exp(-0.1), 10);
    expect(orbitZoom(orbit, 100).distance).toBeCloseTo(6 * Math.exp(0.1), 10);
  });
  it("stays between 2 m and 12 m", () => {
    expect(MIN_DISTANCE).toBe(2);
    expect(MAX_DISTANCE).toBe(12);
    expect(orbitZoom(orbit, -10_000).distance).toBe(2);
    expect(orbitZoom(orbit, 10_000).distance).toBe(12);
  });
});

describe("cameraPosition", () => {
  const flat = () => 0;
  it("sits behind the target, opposite the yaw direction", () => {
    const camera = cameraPosition(
      { yaw: Math.PI / 2, pitch: 0, distance: 5 },
      { x: 1, y: 2, z: 3 },
      flat,
    );
    expect(camera.x).toBeCloseTo(-4, 10);
    expect(camera.y).toBeCloseTo(2, 10);
    expect(camera.z).toBeCloseTo(3, 10);
  });
  it("rises with the pitch", () => {
    const camera = cameraPosition(
      { yaw: 0, pitch: Math.PI / 6, distance: 4 },
      { x: 0, y: 1, z: 0 },
      flat,
    );
    expect(camera.y).toBeCloseTo(3, 10);
    expect(camera.z).toBeCloseTo(-4 * Math.cos(Math.PI / 6), 10);
  });
  it("never goes under the terrain", () => {
    const camera = cameraPosition(
      { yaw: 0, pitch: -0.35, distance: 12 },
      { x: 0, y: 1, z: 0 },
      () => 2,
    );
    expect(camera.y).toBe(2.4);
  });
});

describe("orbitTurn (REQ-015 touch look)", () => {
  it("adds the yaw and pitch in radians, like a drag", () => {
    const next = orbitTurn(orbit, -0.5, 0.2);
    expect(next.yaw).toBeCloseTo(-0.5, 10);
    expect(next.pitch).toBeCloseTo(0.5, 10);
    expect(next.distance).toBe(6);
    expect(orbitTurn(orbit, -0.5, 0.2)).toEqual(orbitDrag(orbit, 100, 40));
  });
  it("keeps the pitch between the limits", () => {
    expect(orbitTurn(orbit, 0, 2).pitch).toBe(1.35);
    expect(orbitTurn(orbit, 0, -2).pitch).toBe(-0.35);
  });
});
