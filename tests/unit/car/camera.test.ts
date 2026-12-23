// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { CHASE_BASE_FOV, CHASE_MAX_FOV, updateChaseCamera } from "../../../src/car/camera";
import { redHatchback } from "../../../src/car/spec";

const parked = { x: 10, z: 20, heading: 0, speed: 0, steerAngle: 0 };

describe("updateChaseCamera", () => {
  it("starts behind and above the car, looking over its centre", () => {
    expect(updateChaseCamera(parked, 11, 0)).toEqual({
      position: { x: 10, y: 14, z: 14 },
      lookAt: { x: 10, y: 12, z: 20 },
      fov: 55,
    });
  });

  it("looks ahead of a moving car in its heading", () => {
    const view = updateChaseCamera({ ...parked, heading: Math.PI / 2, speed: 10 }, 11, 0);

    expect(view.position).toEqual({ x: 4, y: 14, z: 20 });
    expect(view.lookAt).toEqual({ x: 13.5, y: 12, z: 20 });
  });

  it("looks in the direction of travel while reversing", () => {
    const view = updateChaseCamera({ ...parked, speed: -4 }, 11, 0);

    expect(view.position).toEqual({ x: 10, y: 14, z: 14 });
    expect(view.lookAt).toEqual({ x: 10, y: 12, z: 18.6 });
  });

  it("smooths both points by the elapsed render time", () => {
    const previous = updateChaseCamera(parked, 11, 0);
    const moved = { ...parked, x: 18, z: 22, speed: 10 };
    const halfLife = Math.log(2) / 7;

    expect(updateChaseCamera(moved, 15, 0, previous)).toEqual(previous);
    const halfway = updateChaseCamera(moved, 15, halfLife, previous);
    // The place aims 0.07 s (0.7 m) ahead of 6 m behind the car.
    expect(halfway.position.x).toBe(14);
    expect(halfway.position.y).toBe(16);
    expect(halfway.position.z).toBeCloseTo((14 + 16.7) / 2, 12);
    expect(halfway.lookAt).toEqual({ x: 14, y: 14, z: 22.75 });
    const afterTwoFrames = updateChaseCamera(moved, 15, halfLife, halfway);
    const direct = updateChaseCamera(moved, 15, 2 * halfLife, previous);
    expect(direct.position).toEqual(afterTwoFrames.position);
    expect(direct.lookAt).toEqual(afterTwoFrames.lookAt);
    // The field of view eases at its own rate, so it is only close.
    expect(direct.fov).toBeCloseTo(afterTwoFrames.fov, 12);
    expect(previous.position).toEqual({ x: 10, y: 14, z: 14 });
  });
});

describe("camera on the road", () => {
  /** Metres from the camera to the car after 5 s at one speed. */
  function distanceAt(speed: number, dt: number) {
    let car = { ...parked, x: 0, z: 0, speed };
    let view = updateChaseCamera(car, 0, 0);
    for (let time = 0; time < 5; time += dt) {
      car = { ...car, z: car.z + speed * dt };
      view = updateChaseCamera(car, 0, dt, view);
    }
    return car.z - view.position.z;
  }

  it("lets the car draw away with the speed, but less than 5 m at the top speed", () => {
    expect(distanceAt(50 / 3.6, 1 / 60)).toBeCloseTo(6.9, 1);
    expect(distanceAt(100 / 3.6, 1 / 60)).toBeCloseTo(7.8, 1);
    expect(distanceAt(redHatchback.maxSpeed, 1 / 60)).toBeLessThan(11);
  });

  it("keeps about the same distance at 30, 60 and 144 frames per second", () => {
    const distances = [30, 60, 144].map((fps) => distanceAt(100 / 3.6, 1 / fps));
    expect(Math.max(...distances) - Math.min(...distances)).toBeLessThan(0.35);
  });

  it("turns half the way to the path of a sliding car, and does not jump when it spins", () => {
    const slide = (speed: number, slipAngle: number) =>
      updateChaseCamera(
        {
          ...parked,
          x: 0,
          z: 0,
          speed,
          tyres: {
            yawRate: 0,
            lateralAccel: 0,
            slipAngle,
            frontSlip: 0,
            rearSlip: 0,
            rearLocked: true,
            roadSteer: 0,
          },
        },
        0,
        0,
      );
    // The nose points 0.4 rad to the left of the path, so the camera swings to the car's left.
    expect(slide(10, 0.4).position.x).toBeCloseTo(6 * Math.sin(0.2 * Math.cos(0.4)), 12);
    const before = slide(10, Math.PI / 2 - 0.001);
    const after = slide(-10, -Math.PI / 2 + 0.001);
    for (const axis of ["x", "z"] as const) {
      expect(Math.abs(before.position[axis] - after.position[axis])).toBeLessThan(0.02);
      expect(Math.abs(before.lookAt[axis] - after.lookAt[axis])).toBeLessThan(0.02);
    }
  });
});

describe("field of view", () => {
  const atSpeed = (speed: number) => updateChaseCamera({ ...parked, speed }, 0, 0).fov;

  it("is the walking field of view at rest and 10 degrees wider at the top speed", () => {
    expect(CHASE_BASE_FOV).toBe(55);
    expect(CHASE_MAX_FOV).toBe(65);
    expect(atSpeed(0)).toBe(55);
    expect(atSpeed(redHatchback.maxSpeed)).toBe(65);
    expect(atSpeed(3 * redHatchback.maxSpeed)).toBe(65);
  });

  it("is widest at the top speed of the vehicle that drives", () => {
    const slow = { ...redHatchback, maxSpeed: 30 };
    const fov = (speed: number) =>
      updateChaseCamera({ ...parked, speed }, 0, 0, undefined, slow).fov;
    expect(fov(15)).toBe(60);
    expect(fov(30)).toBe(65);
  });

  it("widens smoothly with the speed in both directions", () => {
    expect(atSpeed(redHatchback.maxSpeed / 2)).toBe(60);
    expect(atSpeed(-redHatchback.maxSpeed / 2)).toBe(60);
    const widths = [0, 2, 4, 6, 8, 10, 12, 14].map(atSpeed);
    expect(widths.every((fov, index) => index === 0 || fov > (widths[index - 1] as number))).toBe(
      true,
    );
  });

  it("eases towards the target at the same rate for any frame rate", () => {
    const resting = updateChaseCamera(parked, 0, 0);
    const fast = { ...parked, speed: redHatchback.maxSpeed };
    const full = updateChaseCamera(fast, 0, 1 / 60, resting).fov;
    expect(full).toBeGreaterThan(55);
    expect(full).toBeLessThan(55.5);
    expect(full).toBeCloseTo(55 + 10 * (1 - Math.exp(-3 / 60)), 12);
    const half = updateChaseCamera(fast, 0, 1 / 120, resting);
    const twice = updateChaseCamera(fast, 0, 1 / 120, half).fov;
    expect(twice).toBeCloseTo(full, 12);
    expect(updateChaseCamera(fast, 0, 0, resting).fov).toBe(55);
  });
});
