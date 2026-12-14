// SPDX-License-Identifier: GPL-3.0-or-later
import type { CarState } from "./physics";

interface CameraPoint {
  x: number;
  y: number;
  z: number;
}

export interface ChaseCameraState {
  position: CameraPoint;
  lookAt: CameraPoint;
}

const followDistance = 6;
const cameraHeight = 3;
const targetHeight = 1;
const lookAheadSeconds = 0.35;
const smoothingRate = 7;

function interpolate(from: CameraPoint, to: CameraPoint, amount: number): CameraPoint {
  return {
    x: from.x + (to.x - from.x) * amount,
    y: from.y + (to.y - from.y) * amount,
    z: from.z + (to.z - from.z) * amount,
  };
}

/** Sample the chase camera using render delta in seconds and ground height at the car. */
export function updateChaseCamera(
  car: Pick<CarState, "x" | "z" | "heading" | "speed">,
  groundY: number,
  dt: number,
  previous?: ChaseCameraState,
): ChaseCameraState {
  const forwardX = Math.sin(car.heading);
  const forwardZ = Math.cos(car.heading);
  const lookAhead = car.speed * lookAheadSeconds;
  const position = {
    x: car.x - forwardX * followDistance,
    y: groundY + cameraHeight,
    z: car.z - forwardZ * followDistance,
  };
  const lookAt = {
    x: car.x + forwardX * lookAhead,
    y: groundY + targetHeight,
    z: car.z + forwardZ * lookAhead,
  };

  if (previous === undefined) {
    return { position, lookAt };
  }

  const amount = -Math.expm1(-smoothingRate * dt);
  return {
    position: interpolate(previous.position, position, amount),
    lookAt: interpolate(previous.lookAt, lookAt, amount),
  };
}
