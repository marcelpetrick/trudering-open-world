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
/** REQ-075: 45 degrees up, so that the sun and the moon come into the picture. */
const MIN_PITCH = -Math.PI / 4;
const MAX_PITCH = 1.35;
/** Radians per dragged pixel. */
export const DRAG_RATE = 0.005;
/** Zoom factor e^(rate × wheel delta). */
const ZOOM_RATE = 0.001;
/** Smallest height of the camera above the ground in metres. */
const GROUND_CLEARANCE = 0.4;
/** From this pitch on the view goes up as far as the player asks, also when the ground is in the way. */
const UPWARDS = -0.35;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** Turns the orbit by yaw and pitch in radians (a drag, pointer.ts), within the pitch limits. */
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

/** Where the camera stands, and how far (m) the point that it looks at goes up. */
export interface OrbitPlace extends Vec3 {
  readonly raised: number;
}

/**
 * Camera position behind the target, kept above the ground. Where the ground stops the camera, a
 * view upwards goes on: the point that it looks at rises instead.
 */
export function cameraPosition(
  orbit: Orbit,
  target: Vec3,
  groundAt: (x: number, z: number) => number,
): OrbitPlace {
  const flat = orbit.distance * Math.cos(orbit.pitch);
  const x = target.x - flat * Math.sin(orbit.yaw);
  const z = target.z - flat * Math.cos(orbit.yaw);
  const wish = target.y + orbit.distance * Math.sin(orbit.pitch);
  const y = Math.max(wish, groundAt(x, z) + GROUND_CLEARANCE);
  return { x, y, z, raised: (y - wish) * clamp(orbit.pitch / UPWARDS, 0, 1) };
}
