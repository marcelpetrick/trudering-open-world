// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057: the camera behind the airplane, never in a house or below the ground.
import { describe, expect, it } from "vitest";
import { EYE_RADIUS } from "../../../src/game/eyeWay";
import {
  newPlaneCamera,
  showsPlane,
  turnPlaneCamera,
  updatePlaneCamera,
  zoomPlaneCamera,
  type PlaneCamera,
} from "../../../src/plane/camera";
import type { SolidSource } from "../../../src/plane/solids";
import { house, inBox, solidsOf } from "./fixtures";

const pose = (x: number, y: number, z: number, heading = 0) => ({
  x,
  y,
  z,
  heading,
  pitch: 0,
  bank: 0,
});
function settle(
  camera: PlaneCamera,
  at: ReturnType<typeof pose>,
  source: Partial<SolidSource> = {},
  frames = 240,
  moving = false,
) {
  const solids = solidsOf(source);
  solids.prepare(at.x, at.z);
  for (let i = 0; i < frames; i++) updatePlaneCamera(camera, at, 1 / 60, moving, solids);
  return camera;
}
const distance = ({ eye, target }: PlaneCamera) =>
  Math.hypot(eye.x - target.x, eye.y - target.y, eye.z - target.z);

describe("REQ-057 plane camera", () => {
  it("looks at the plane from behind and above", () => {
    const { eye, target } = settle(newPlaneCamera(0), pose(0, 50, 0));
    expect(target.x).toBe(0);
    expect(target.z).toBe(0);
    expect(eye.x).toBeCloseTo(0, 10);
    expect(eye.z).toBeLessThan(-5);
    expect(eye.y).toBeGreaterThan(51);
  });

  it("follows a turn a little later", () => {
    const camera = newPlaneCamera(0);
    settle(camera, pose(0, 50, 0, 1), {}, 6);
    const early = Math.atan2(-camera.eye.x, -camera.eye.z);
    expect(early).toBeGreaterThan(0.1);
    expect(early).toBeLessThan(0.7);
    settle(camera, pose(0, 50, 0, 1));
    expect(Math.atan2(-camera.eye.x, -camera.eye.z)).toBeCloseTo(1, 2);
  });

  it("turns with the drag and swings back behind the plane once it flies", () => {
    const camera = newPlaneCamera(0);
    turnPlaneCamera(camera, 1, 0.2);
    settle(camera, pose(0, 50, 0));
    expect(Math.atan2(-camera.eye.x, -camera.eye.z)).toBeCloseTo(1, 3);
    turnPlaneCamera(camera, 0, 0);
    settle(camera, pose(0, 50, 0), {}, 30, true);
    // Shortly after the drag the view stays, so the player can look around in flight.
    expect(Math.atan2(-camera.eye.x, -camera.eye.z)).toBeCloseTo(1, 3);
    settle(camera, pose(0, 50, 0), {}, 480, true);
    expect(Math.abs(camera.eye.x)).toBeLessThan(0.1);
    turnPlaneCamera(camera, 0, 9);
    settle(camera, pose(0, 50, 0));
    expect(camera.eye.z).toBeLessThan(0);
  });

  it("swings back the short way after more than half a turn", () => {
    const camera = newPlaneCamera(0);
    turnPlaneCamera(camera, 2 * Math.PI + 0.5, 0);
    settle(camera, pose(0, 50, 0), {}, 120, true);
    expect(camera.look.yaw).toBeLessThanOrEqual(0.5 + 1e-9);
  });

  it("zooms between 4 m and 40 m", () => {
    const camera = newPlaneCamera(0);
    zoomPlaneCamera(camera, -10_000);
    expect(distance(settle(camera, pose(0, 90, 0)))).toBeCloseTo(4, 2);
    zoomPlaneCamera(camera, 100_000);
    expect(distance(settle(camera, pose(0, 90, 0), {}, 900))).toBeCloseTo(40, 1);
  });

  it("stays above the ground when it looks up from below", () => {
    const camera = newPlaneCamera(0);
    turnPlaneCamera(camera, 0, -9);
    const { eye } = settle(camera, pose(0, 1.1, 0));
    expect(eye.y).toBeGreaterThanOrEqual(EYE_RADIUS - 1e-3);
  });

  it("REQ-075 looks 45 degrees up at the sky in the air", () => {
    const camera = newPlaneCamera(0);
    turnPlaneCamera(camera, 0, -9);
    const { eye, target } = settle(camera, pose(0, 60, 0));
    expect(Math.atan2(target.y - eye.y, target.z - eye.z)).toBeCloseTo(Math.PI / 4, 9);
  });

  it("comes closer in front of a wall at once, and moves back slowly", () => {
    const wall = { x0: -10, x1: 10, z0: -9, z1: -3, top: 20 };
    const source = { houses: [house(wall)] };
    const camera = settle(newPlaneCamera(0), pose(0, 8, 40), source);
    const free = distance(camera);
    settle(camera, pose(0, 8, 0), source, 1);
    const { eye } = camera;
    expect(inBox(wall, eye.x, eye.y, eye.z)).toBe(false);
    expect(eye.z).toBeGreaterThan(-3);
    const near = distance(camera);
    expect(near).toBeLessThan(free - 2);
    settle(camera, pose(0, 8, 40), source, 1);
    expect(distance(camera)).toBeLessThan(near + 1);
    settle(camera, pose(0, 8, 40), source);
    expect(distance(camera)).toBeCloseTo(free, 1);
  });

  const back = (top: number) => house({ x0: -20, x1: 20, z0: -9, z1: -1.2, top });
  it("goes over a wall right behind the plane, and back when there is room again", () => {
    const source = { houses: [back(30)] };
    const camera = settle(newPlaneCamera(0), pose(0, 8, 0), source);
    expect(distance(camera)).toBeGreaterThanOrEqual(3);
    expect(camera.eye.y).toBeGreaterThan(10);
    expect(camera.eye.x).toBeCloseTo(0, 10);
    settle(camera, pose(0, 8, 40), source);
    expect(camera.detour).toEqual({ index: 0, yaw: 0, pitch: 0 });
    expect(distance(camera)).toBeCloseTo(7, 1);
  });

  it("goes beside the plane when a roof blocks the way over the wall", () => {
    const roof = house({ x0: -20, x1: 20, z0: -20, z1: 20, top: 0 }).translate(0, 11.7, 0);
    const source = { houses: [back(30), roof] };
    for (const solid of source.houses) solid.computeBoundingSphere();
    const camera = settle(newPlaneCamera(0), pose(0, 8, 0), source);
    expect(distance(camera)).toBeGreaterThanOrEqual(3);
    expect(Math.abs(camera.eye.x)).toBeGreaterThan(2);
    // It stays on that side instead of swinging to and fro.
    const { index } = camera.detour;
    expect(index).toBeGreaterThan(3);
    for (let frame = 0; frame < 60; frame++) {
      settle(camera, pose(0, 8, frame / 100), source, 1);
      expect(camera.detour.index).toBe(index);
    }
  });

  it("takes the longest way when none has room, and hides the plane when that is too short", () => {
    const camera = newPlaneCamera(0);
    // A bare shell around the plane: the eye gets 1 m out, and 2.4 m straight up.
    const shell = {
      touch: (x: number, y: number, z: number) => (Math.hypot(x, z) > 0.9 || y > 10.9 ? 1 : 0),
    };
    for (let i = 0; i < 240; i++) updatePlaneCamera(camera, pose(0, 8, 0), 1 / 60, false, shell);
    expect(camera.detour.index).toBe(3);
    expect(showsPlane(camera)).toBe(true);
    const tight = { touch: (x: number, y: number, z: number) => Math.hypot(x, y - 8.4, z) - 1 };
    updatePlaneCamera(camera, pose(0, 8, 0), 1 / 60, false, tight);
    expect(distance(camera)).toBeLessThan(1.1);
    expect(showsPlane(camera)).toBe(false);
  });

  it("asks for no more places than before while the way behind the plane is free", () => {
    let asked = 0;
    const open = { touch: () => (asked++, 0) };
    updatePlaneCamera(newPlaneCamera(0), pose(0, 50, 0), 1 / 60, true, open);
    // 7 m in steps of 0.3 m.
    expect(asked).toBe(24);
  });
});
