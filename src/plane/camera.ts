// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The camera behind and above the toy airplane (REQ-057). A drag turns the view around the plane;
 * once it flies on, the view swings back behind it. The eye moves out from the plane like a small
 * ball and stops at the first wall, crown or ground, so it is never inside a house or below the
 * ground. When something is right behind the plane, the view goes over it or beside it. While a balloon
 * falls, the view turns down as far as it takes to see it (REQ-096); the eye does not move for that. After
 * the burst the view only goes on with that turn, and only as long as the splash is in the picture. So it
 * stays as it is for a balloon from a low height, whose splash is gone before the view could follow.
 */
import { CHASE_BASE_FOV } from "../car/camera";
import { freeWay, type Touch } from "../game/eyeWay";
import { orbitTurn, type Orbit } from "../game/orbitCamera";
import type { PlanePose } from "./flight";

const NEAREST = 4;
const FARTHEST = 40;
const START: Orbit = { yaw: 0, pitch: 0.3, distance: 7 };
/** The eye looks at a point this far above the middle of the plane, inside its ball. */
const LIFT = 0.4;
/** With less way than this behind the plane the view goes around the obstacle, in metres. */
const ROOM = 3;
/** Ways around it: turn and lift of the view in radians, the first one is the plain view. */
const DETOURS = [
  [0, 0],
  [0, 0.4],
  [0, 0.8],
  [0, 1.2],
  [0.7, 0.2],
  [-0.7, 0.2],
  [1.4, 0.2],
  [-1.4, 0.2],
] as const;
const DETOUR_RATE = 8;
/** The view never gets steeper than this from above. */
const STEEPEST = 1.5;
/** Nearer than this the plane is not drawn, in metres. */
const CLOSE = 1.5;
/** How fast the view follows a turn, moves back out and swings behind the plane, per second. */
const FOLLOW_RATE = 4.5;
const OUT_RATE = 2.5;
const SWING_RATE = 1.6;
/** How fast the view comes back up when there is no balloon to see, per second. */
const UP_RATE = 1.6;
/** The view swings back this long after the last drag, in seconds. */
const LOOK_SECONDS = 1.2;
/** A balloon stays so far above the lower edge of the picture, as an angle at the eye. */
const EDGE = 0.09;
/** Lowest place in the picture for a balloon, below its middle (rad). */
const LOWEST = (CHASE_BASE_FOV * Math.PI) / 360 - EDGE;
/** The view turns down by so much at most (rad), so that the plane stays in the picture. */
const MOST_DIP = 0.4;
/** For a splash the view turns down so many times as far as it had to for the balloon at its burst. */
const GOES_ON = 2;
/** Half the width of the picture at a distance of 1 m, as if it were square. */
const HALF_WIDTH = Math.tan((CHASE_BASE_FOV * Math.PI) / 360);

type Place = Readonly<Record<"x" | "y" | "z", number>>;
/** A balloon that falls, or the place where one has burst; only that has an `on` (throws/flight.ts). */
type Watched = Place & { readonly on?: string };

export interface PlaneCamera {
  /** The view of the player relative to the plane: 0 is straight behind it. */
  look: Orbit;
  /** Heading that the view follows. */
  follow: number;
  /** Distance of the eye now: shorter than the wish in front of an obstacle. */
  boom: number;
  sinceDrag: number;
  /** The way around an obstacle behind the plane: its place in DETOURS, and the view now. */
  readonly detour: { index: number; yaw: number; pitch: number };
  readonly eye: { x: number; y: number; z: number };
  readonly target: { x: number; y: number; z: number };
  /** Balloons that fall or have just burst (throws/scene.ts), and how far the view turns down (rad). */
  watched: readonly Watched[];
  dip: number;
  /** How far the view may turn down for each splash (rad); 0 once it has left the picture. */
  readonly splashes: WeakMap<Place, number>;
}

export function newPlaneCamera(heading: number): PlaneCamera {
  return {
    look: START,
    follow: heading,
    boom: START.distance,
    sinceDrag: Infinity,
    detour: { index: 0, yaw: 0, pitch: 0 },
    eye: { x: 0, y: 0, z: 0 },
    target: { x: 0, y: 0, z: 0 },
    ...{ watched: [], dip: 0, splashes: new WeakMap() },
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
/** Closes a part of the gap; the last thousandth of a radian at once, so that it ends. */
const approach = (from: number, to: number, part: number) =>
  Math.abs(to - from) < 1e-3 ? to : from + (to - from) * part;

const way = { x: 0, y: 0, z: 0 };
/** Sets `way` to the direction from the plane to the eye. */
function wayTo(yaw: number, pitch: number) {
  way.x = -Math.sin(yaw) * Math.cos(pitch);
  way.y = Math.sin(pitch);
  way.z = -Math.cos(yaw) * Math.cos(pitch);
}

/**
 * Picks the way around an obstacle right behind the plane: over it first, else beside it. Keeps
 * the last one as long as it has room, so the view does not swing to and fro.
 */
function evade({ look, follow, target, detour }: PlaneCamera, solids: Touch) {
  const room = (index: number) => {
    const [yaw, pitch] = DETOURS[index] as (typeof DETOURS)[number];
    wayTo(follow + look.yaw + yaw, Math.min(STEEPEST, look.pitch + pitch));
    return freeWay(target, way, ROOM, solids);
  };
  if (room(0) >= ROOM) return 0;
  if (detour.index > 0 && room(detour.index) >= ROOM) return detour.index;
  let best = 0;
  let most = 0;
  for (let index = 1; index < DETOURS.length; index++) {
    const free = room(index);
    if (free <= most) continue;
    best = index;
    most = free;
    if (free >= ROOM) break;
  }
  return best;
}

/** How far the view turns down for a splash that needs so much (rad), and that is seen or not. */
function dipFor({ splashes }: PlaneCamera, splash: Place, need: number, seen: boolean): number {
  const most = seen ? (splashes.get(splash) ?? Math.min(MOST_DIP, GOES_ON * need)) : 0;
  splashes.set(splash, most);
  return Math.min(need, most);
}

/** Turns the view down about the eye when a balloon would leave the picture at its lower edge. */
function watch(camera: PlaneCamera, seconds: number) {
  const { eye, target, watched } = camera;
  // Without room for the eye there is no view that could turn.
  if ((watched.length === 0 && camera.dip === 0) || camera.boom === 0) return;
  const [x, y, z] = [target.x - eye.x, target.y - eye.y, target.z - eye.z];
  const flat = Math.hypot(x, z);
  const down = Math.atan2(-y, flat);
  let wish = 0;
  for (const at of watched) {
    const [dx, dz] = [at.x - eye.x, at.z - eye.z];
    const ahead = (dx * x + dz * z) / flat;
    const below = Math.atan2(eye.y - at.y, ahead) - down;
    const need = below - LOWEST;
    if (at.on === undefined) {
      if (ahead > 0) wish = Math.max(wish, need);
      continue;
    }
    const depth = Math.hypot(ahead, eye.y - at.y) * Math.cos(below - camera.dip);
    const aside = Math.abs(dx * z - dz * x) / flat;
    const seen = need < camera.dip + EDGE && aside < depth * HALF_WIDTH;
    wish = Math.max(wish, dipFor(camera, at, need, seen));
  }
  wish = Math.min(MOST_DIP, wish);
  const rate = wish > camera.dip ? FOLLOW_RATE : UP_RATE;
  camera.dip = approach(camera.dip, wish, share(rate, seconds));
  const turned = Math.min(STEEPEST, down + camera.dip);
  if (turned <= down) return;
  const wide = (Math.hypot(flat, y) * Math.cos(turned)) / flat;
  target.x = eye.x + x * wide;
  target.y = eye.y - Math.hypot(flat, y) * Math.sin(turned);
  target.z = eye.z + z * wide;
}

/** Moves `eye` and `target` on by one frame; `moving` tells whether the player steers. */
export function updatePlaneCamera(
  camera: PlaneCamera,
  pose: PlanePose,
  seconds: number,
  moving: boolean,
  solids: Touch,
): void {
  camera.follow += (pose.heading - camera.follow) * share(FOLLOW_RATE, seconds);
  camera.sinceDrag += seconds;
  if (moving && camera.sinceDrag > LOOK_SECONDS) {
    const { yaw } = camera.look;
    camera.look = { ...camera.look, yaw: yaw - yaw * share(SWING_RATE, seconds) };
  }
  const { look, eye, target, detour } = camera;
  target.x = pose.x;
  target.y = pose.y + LIFT;
  target.z = pose.z;
  const aim = () => {
    wayTo(camera.follow + look.yaw + detour.yaw, Math.min(STEEPEST, look.pitch + detour.pitch));
    return freeWay(target, way, look.distance, solids);
  };
  let free = aim();
  // Most frames have room behind the plane and end here, at no extra cost.
  if (free < ROOM || detour.index > 0) {
    detour.index = evade(camera, solids);
  }
  const [yaw, pitch] = DETOURS[detour.index] as (typeof DETOURS)[number];
  if (yaw !== detour.yaw || pitch !== detour.pitch) {
    const part = share(DETOUR_RATE, seconds);
    detour.yaw = approach(detour.yaw, yaw, part);
    detour.pitch = approach(detour.pitch, pitch, part);
    free = aim();
  }
  camera.boom += (look.distance - camera.boom) * share(OUT_RATE, seconds);
  camera.boom = Math.min(camera.boom, free);
  eye.x = target.x + camera.boom * way.x;
  eye.y = target.y + camera.boom * way.y;
  eye.z = target.z + camera.boom * way.z;
  watch(camera, seconds);
}

/** False while the eye is so near that the pilot and the wings would fill the view. */
export function showsPlane({ boom }: PlaneCamera): boolean {
  return boom >= CLOSE;
}
