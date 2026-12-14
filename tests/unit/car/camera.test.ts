// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { updateChaseCamera } from "../../../src/car/camera";

const parked = { x: 10, z: 20, heading: 0, speed: 0, steerAngle: 0 };

describe("updateChaseCamera", () => {
  it("starts behind and above the car, looking over its centre", () => {
    expect(updateChaseCamera(parked, 11, 0)).toEqual({
      position: { x: 10, y: 14, z: 14 },
      lookAt: { x: 10, y: 12, z: 20 },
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
    expect(halfway).toEqual({
      position: { x: 14, y: 16, z: 15 },
      lookAt: { x: 14, y: 14, z: 22.75 },
    });
    const afterTwoFrames = updateChaseCamera(moved, 15, halfLife, halfway);
    expect(updateChaseCamera(moved, 15, 2 * halfLife, previous)).toEqual(afterTwoFrames);
    expect(previous.position).toEqual({ x: 10, y: 14, z: 14 });
  });
});
