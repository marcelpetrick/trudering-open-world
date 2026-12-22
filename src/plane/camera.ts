// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The camera behind and above the toy airplane (REQ-057). A drag turns the view around the plane;
 * once it flies on, the view swings back behind it. The eye moves out from the plane like a small
 * ball and stops at the first wall, crown or ground, so it is never inside a house or below the
 * ground.
 */
import { orbitTurn, type Orbit } from "../game/orbitCamera";
import type { PlanePose } from "./flight";
import type { Solids } from "./solids";

/** The ball around the eye, wide enough for the near clip plane, in metres. */
export const EYE_RADIUS = 0.35;
const NEAREST = 4;
const FARTHEST = 40;
const START: Orbit = { yaw: 0, pitch: 0.3, distance: 7 };
/** The eye looks at a point this far above the middle of the plane, inside its ball. */
const LIFT = 0.4;
/** Distance between two tested places of the eye, in metres. */
const PROBE = 0.3;
const FREE = 1e-4;
/** How fast the view follows a turn, moves back out and swings behind the plane, per second. */
const FOLLOW_RATE = 4.5;
const OUT_RATE = 2.5;
const SWING_RATE = 1.6;
/** The view swings back this long after the last drag, in seconds. */
const LOOK_SECONDS = 1.2;

export interface PlaneCamera {
  /** The view of the player relative to the plane: 0 is straight behind it. */
  look: Orbit;
  /** Heading that the view follows. */
  follow: number;
  /** Distance of the eye now: shorter than the wish in front of an obstacle. */
  boom: number;
  sinceDrag: number;
  readonly eye: { x: number; y: number; z: number };
  readonly target: { x: number; y: number; z: number };
}

export function newPlaneCamera(heading: number): PlaneCamera {
  return {
    look: START,
    follow: heading,
    boom: START.distance,
    sinceDrag: Infinity,
    eye: { x: 0, y: 0, z: 0 },
    target: { x: 0, y: 0, z: 0 },
  };
}

/** Turns the view by a drag, in radians, with the signs and pitch limits of the walk camera. */
export function turnPlaneCamera(camera: PlaneCamera, yaw: number, pitch: number): void {
  const look = orbitTurn(camera.look, yaw, pitch);
  // Within half a turn, so the view swings back the short way.
  camera.look = { ...look, yaw: Math.atan2(Math.sin(look.yaw), Math.cos(look.yaw)) };
  camera.sinceDrag = 0;
}

/** Zooms like the wheel of the walk camera: a positive delta moves away. */
export function zoomPlaneCamera(camera: PlaneCamera, delta: number): void {
  const distance = camera.look.distance * Math.exp(delta / 1000);
  camera.look = { ...camera.look, distance: Math.min(FARTHEST, Math.max(NEAREST, distance)) };
}

const share = (rate: number, seconds: number) => 1 - Math.exp(-rate * seconds);

/** Moves `eye` and `target` on by one frame; `moving` tells whether the player steers. */
export function updatePlaneCamera(
  camera: PlaneCamera,
  pose: PlanePose,
  seconds: number,
  moving: boolean,
  solids: Pick<Solids, "touch">,
): void {
  camera.follow += (pose.heading - camera.follow) * share(FOLLOW_RATE, seconds);
  camera.sinceDrag += seconds;
  if (moving && camera.sinceDrag > LOOK_SECONDS) {
    const { yaw } = camera.look;
    camera.look = { ...camera.look, yaw: yaw - yaw * share(SWING_RATE, seconds) };
  }
  const { look, eye, target } = camera;
  target.x = pose.x;
  target.y = pose.y + LIFT;
  target.z = pose.z;
  const yaw = camera.follow + look.yaw;
  const bx = -Math.sin(yaw) * Math.cos(look.pitch);
  const by = Math.sin(look.pitch);
  const bz = -Math.cos(yaw) * Math.cos(look.pitch);
  let free = 0;
  while (free < look.distance) {
    const next = Math.min(look.distance, free + PROBE);
    const x = target.x + next * bx;
    const y = target.y + next * by;
    const z = target.z + next * bz;
    if (solids.touch(x, y, z, EYE_RADIUS) > FREE) break;
    free = next;
  }
  camera.boom += (look.distance - camera.boom) * share(OUT_RATE, seconds);
  camera.boom = Math.min(camera.boom, free);
  eye.x = target.x + camera.boom * bx;
  eye.y = target.y + camera.boom * by;
  eye.z = target.z + camera.boom * bz;
}
