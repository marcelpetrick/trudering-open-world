// SPDX-License-Identifier: GPL-3.0-or-later
import type { ChaseLook } from "./look";
import type { CarState } from "./physics";
import { redHatchback, type VehicleSpec } from "./spec";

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
  /** How the player looks around; it turns the view, and not the places here (look.ts). */
  look?: ChaseLook | undefined;
}

/** The walking field of view, and the widest one, at the top speed. */
export const CHASE_BASE_FOV = 55;
export const CHASE_MAX_FOV = 65;

const lookAheadSeconds = 0.35;
const fovRate = 3;
/** The camera aims this far (s) ahead of its place, so the car draws away only half as far. */
const leadSeconds = 0.07;
/** In a slide the camera turns this share of the way from the car's heading to its path. */
const pathShare = 0.5;
/** In a jump the camera rises by this share of the height of the car, and only looks up the rest. */
const riseShare = 0.5;

/** The field of view for a speed: smoothstep from rest to the top speed. */
function targetFov(speed: number, maxSpeed: number): number {
  const fraction = Math.min(1, Math.abs(speed) / maxSpeed);
  return CHASE_BASE_FOV + (CHASE_MAX_FOV - CHASE_BASE_FOV) * fraction ** 2 * (3 - 2 * fraction);
}

function interpolate(from: CameraPoint, to: CameraPoint, amount: number): CameraPoint {
  return {
    x: from.x + (to.x - from.x) * amount,
    y: from.y + (to.y - from.y) * amount,
    z: from.z + (to.z - from.z) * amount,
  };
}

/**
 * Sample the chase camera using render delta in seconds and the height of the car. In a slide
 * it looks between the heading and the path, so the road ahead stays in view.
 */
export function updateChaseCamera(
  car: Pick<CarState, "x" | "z" | "heading" | "speed" | "tyres" | "flight">,
  groundY: number,
  dt: number,
  previous?: ChaseCameraState,
  spec: Pick<VehicleSpec, "maxSpeed" | "camera"> = redHatchback,
): ChaseCameraState {
  const { distance, height, target, rate } = spec.camera;
  const slip = car.tyres?.slipAngle ?? 0;
  // The slip angle changes its sign with the speed when a spinning car starts to slide
  // backwards. The cosine takes both to 0 there, so the view does not jump.
  const along = car.speed * Math.cos(slip);
  const view = car.heading - pathShare * slip * Math.cos(slip);
  const forwardX = Math.sin(view);
  const forwardZ = Math.cos(view);
  const lookAhead = along * lookAheadSeconds;
  const position = {
    x: car.x - forwardX * distance,
    y: groundY + height - (1 - riseShare) * (car.flight?.above ?? 0),
    z: car.z - forwardZ * distance,
  };
  const lookAt = {
    x: car.x + forwardX * lookAhead,
    y: groundY + target,
    z: car.z + forwardZ * lookAhead,
  };

  const fov = targetFov(car.speed, spec.maxSpeed);
  if (previous === undefined) return { position, lookAt, fov };
  position.x += forwardX * along * leadSeconds;
  position.z += forwardZ * along * leadSeconds;

  const amount = -Math.expm1(-rate * dt);
  const fovAmount = -Math.expm1(-fovRate * dt);
  return {
    position: interpolate(previous.position, position, amount),
    lookAt: interpolate(previous.lookAt, lookAt, amount),
    fov: previous.fov + (fov - previous.fov) * fovAmount,
  };
}
