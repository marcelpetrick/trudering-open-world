// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  FRAMES,
  TICKS_PER_FRAME,
  cameraAt,
  ease,
  farPlane,
  fogDensity,
  keyEvents,
  landing,
  mixPose,
  overlay,
  type ShotState,
} from "../../tools/clipTimeline";

const walkCam = { eye: { x: 0, y: 4, z: -6 }, target: { x: 0, y: 1.5, z: 0 } };
const chaseCam = { eye: { x: 10, y: 3, z: 0 }, target: { x: 10, y: 1, z: 6 } };
type Pose = ReturnType<typeof mixPose>;

function expectPose(actual: Pose | undefined, expected: Pose) {
  for (const end of ["eye", "target"] as const) {
    for (const axis of ["x", "y", "z"] as const) {
      expect(actual?.[end][axis]).toBeCloseTo(expected[end][axis], 9);
    }
  }
}

const state: ShotState = {
  game: chaseCam,
  walkCam,
  player: { x: 0, y: 0, z: 0, heading: 0 },
  car: { x: 10, y: 0, z: 6, heading: 0 },
  carStart: { x: 10, y: 0, z: 6, heading: 0 },
  sign: { x: 2, y: 0, z: 3 },
};

describe("clip timeline", () => {
  it("has 10 s at 30 fps with two 60 Hz ticks per frame", () => {
    expect(FRAMES).toBe(300);
    expect(TICKS_PER_FRAME).toBe(2);
  });

  it("eases in and out and clamps outside 0..1", () => {
    expect([-1, 0, 0.25, 0.5, 0.75, 1, 2].map(ease)).toEqual([0, 0, 0.0625, 0.5, 0.9375, 1, 1]);
  });

  it("mixes two camera poses", () => {
    expect(mixPose(walkCam, chaseCam, 0)).toEqual(walkCam);
    expect(mixPose(walkCam, chaseCam, 1)).toEqual(chaseCam);
    expect(mixPose(walkCam, chaseCam, 0.5)).toEqual({
      eye: { x: 5, y: 3.5, z: -3 },
      target: { x: 5, y: 1.25, z: 3 },
    });
  });

  it("walks at 5 s, presses F at 7 s and drives from 7.5 s", () => {
    expect(keyEvents(0)).toEqual([[], []]);
    expect(keyEvents(150)).toEqual([[{ code: "KeyW", type: "down" }], []]);
    expect(keyEvents(210)).toEqual([
      [
        { code: "KeyW", type: "up" },
        { code: "KeyF", type: "down" },
        { code: "KeyF", type: "up" },
      ],
      [],
    ]);
    expect(keyEvents(225)).toEqual([[{ code: "KeyW", type: "down" }], []]);
    expect(keyEvents(299)).toEqual([[], []]);
  });

  it("fades the title in the first second and the outro in the last", () => {
    expect(overlay(0)).toEqual({ title: 1, outro: 0 });
    expect(overlay(0.8)).toEqual({ title: 1, outro: 0 });
    expect(overlay(0.95).title).toBeCloseTo(0.5, 9);
    expect(overlay(1.5)).toEqual({ title: 0, outro: 0 });
    expect(overlay(9.15).outro).toBeCloseTo(0.5, 9);
    expect(overlay(9.9)).toEqual({ title: 0, outro: 1 });
  });

  it("thins the fog with height and keeps the game fog near the ground", () => {
    expect(fogDensity(6)).toBe(0.00165);
    expect(fogDensity(400)).toBeCloseTo(0.000165, 9);
  });

  it("keeps the game far plane low and widens it for the aerial view", () => {
    expect(farPlane(20)).toBe(1400);
    expect(farPlane(3000)).toBe(6000);
  });

  it("version A starts above the slice centre, its edges parallel to the frame", () => {
    const back = 1888 * Math.tan(0.1);
    expectPose(cameraAt("a", 0, state), {
      eye: { x: 0, y: 1900, z: -back },
      target: { x: 0, y: 12, z: 0 },
    });
  });

  it("version A swoops down on a log height scale to land behind the car", () => {
    expect(landing(state)).toEqual({
      eye: { x: 8.5, y: 3.5, z: -6 },
      target: { x: 8.8, y: 1, z: 4 },
    });
    expect(cameraAt("a", 4, state)?.eye.y).toBeCloseTo(1.25 + Math.sqrt(218.5 * 2.5), 9);
    expect(cameraAt("a", 4, state)?.target).toEqual({ x: 4.4, y: 1.25, z: 2 });
    expect(cameraAt("a", 5, state)).toEqual(landing(state));
  });

  it("version A blends into the walk camera, then into the chase camera", () => {
    expectPose(cameraAt("a", 5.4, state), mixPose(landing(state), chaseCam, 0.5));
    expect(cameraAt("a", 6, state)).toBeUndefined();
    expectPose(cameraAt("a", 7.3, state), mixPose(walkCam, chaseCam, 0.5));
    expect(cameraAt("a", 8, state)).toBeUndefined();
  });

  it("version B starts higher, turned by 90 degrees", () => {
    const back = 1988 * Math.tan(0.05);
    expectPose(cameraAt("b", 0, state), {
      eye: { x: back, y: 2000, z: 0 },
      target: { x: 0, y: 12, z: 0 },
    });
  });

  it("version B cuts to a push-in on the street sign", () => {
    const radius = (pose: Pose | undefined) =>
      Math.hypot((pose?.eye.x ?? 0) - 2, (pose?.eye.z ?? 0) - 3);
    const first = cameraAt("b", 2.4, state);
    const last = cameraAt("b", 4.59, state);
    expect(radius(first)).toBeCloseTo(5.5, 9);
    expect(radius(last)).toBeCloseTo(3.2, 4);
    expect(first?.eye.y).toBe(1.7);
    expect(first?.target).toEqual({ x: 2, y: 2.2, z: 3 });
    expect(last?.target).toEqual({ x: 2, y: 2.2, z: 3 });
  });

  it("version B watches the walker from ahead of the car until the F press", () => {
    const shot = { eye: { x: 13, y: 1.5, z: 12.5 }, target: { x: 11.4, y: 1, z: 4.5 } };
    expect(cameraAt("b", 4.6, state)).toEqual(shot);
    expect(cameraAt("b", 7, state)).toEqual(shot);
  });

  it("version B cuts to a fixed low camera for the drive-off", () => {
    const late = cameraAt("b", 9.5, state);
    const later = cameraAt("b", 9.9, { ...state, car: { ...state.car, z: 20 } });
    expect(late?.eye).toEqual(later?.eye);
    expect(late?.eye.y).toBeCloseTo(0.6, 6);
    expect(later?.target).toEqual({ x: 10, y: 0.8, z: 20 });
    expect(cameraAt("b", 7.5, state)).toBeUndefined();
    expect(cameraAt("b", 8.39, state)).toBeUndefined();
    expect(later?.eye).toEqual({ x: 7.2, y: 0.6, z: 24 });
  });
});
