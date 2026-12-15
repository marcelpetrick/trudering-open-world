// SPDX-License-Identifier: GPL-3.0-or-later
import type { CarState } from "./physics";
import { redHatchback } from "./spec";

interface CameraPoint {
  x: number;
  y: number;
  z: number;
}

export interface ChaseCameraState {
  position: CameraPoint;
  lookAt: CameraPoint;
  /** Vertical field of view in degrees. It widens with the speed. */
  fov: number;
}

/** The walking field of view, and the widest one, at the top speed. */
export const CHASE_BASE_FOV = 55;
export const CHASE_MAX_FOV = 65;

const followDistance = 6;
const cameraHeight = 3;
const targetHeight = 1;
const lookAheadSeconds = 0.35;
const smoothingRate = 7;
const fovRate = 3;

/** The field of view for a speed: smoothstep from rest to the top speed. */
function targetFov(speed: number): number {
  const fraction = Math.min(1, Math.abs(speed) / redHatchback.maxSpeed);
  return CHASE_BASE_FOV + (CHASE_MAX_FOV - CHASE_BASE_FOV) * fraction ** 2 * (3 - 2 * fraction);
}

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
    return { position, lookAt, fov: targetFov(car.speed) };
  }

  const amount = -Math.expm1(-smoothingRate * dt);
  const fovAmount = -Math.expm1(-fovRate * dt);
  return {
    position: interpolate(previous.position, position, amount),
    lookAt: interpolate(previous.lookAt, lookAt, amount),
    fov: previous.fov + (targetFov(car.speed) - previous.fov) * fovAmount,
  };
}
