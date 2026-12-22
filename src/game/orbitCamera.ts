// SPDX-License-Identifier: GPL-3.0-or-later
/** Third-person camera around the player: yaw 0 looks along +z, pitch > 0 looks down. */
export interface Orbit {
  yaw: number;
  pitch: number;
  distance: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const MIN_DISTANCE = 2;
export const MAX_DISTANCE = 12;
const MIN_PITCH = -0.35;
const MAX_PITCH = 1.35;
/** Radians per dragged pixel. */
export const DRAG_RATE = 0.005;
/** Zoom factor e^(rate × wheel delta). */
const ZOOM_RATE = 0.001;
/** Smallest height of the camera above the ground in metres. */
const GROUND_CLEARANCE = 0.4;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** Dragging right turns the view right; dragging down raises the camera. */
export function orbitDrag(orbit: Orbit, dx: number, dy: number): Orbit {
  return orbitTurn(orbit, -dx * DRAG_RATE, dy * DRAG_RATE);
}

/** Turns the orbit by yaw and pitch in radians (touch look, REQ-015), within the pitch limits. */
export function orbitTurn(orbit: Orbit, yaw: number, pitch: number): Orbit {
  return {
    ...orbit,
    yaw: orbit.yaw + yaw,
    pitch: clamp(orbit.pitch + pitch, MIN_PITCH, MAX_PITCH),
  };
}

/** Wheel down (positive delta) zooms out. */
export function orbitZoom(orbit: Orbit, wheelDelta: number): Orbit {
  const distance = orbit.distance * Math.exp(wheelDelta * ZOOM_RATE);
  return { ...orbit, distance: clamp(distance, MIN_DISTANCE, MAX_DISTANCE) };
}

/** Camera position behind the target, kept above the ground. */
export function cameraPosition(
  orbit: Orbit,
  target: Vec3,
  groundAt: (x: number, z: number) => number,
): Vec3 {
  const flat = orbit.distance * Math.cos(orbit.pitch);
  const x = target.x - flat * Math.sin(orbit.yaw);
  const z = target.z - flat * Math.cos(orbit.yaw);
  const y = target.y + orbit.distance * Math.sin(orbit.pitch);
  return { x, y: Math.max(y, groundAt(x, z) + GROUND_CLEARANCE), z };
}
