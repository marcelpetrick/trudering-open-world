// SPDX-License-Identifier: GPL-3.0-or-later
// Timeline of the two teaser clips: keys per frame, camera shots, fog and text overlays.
// Pure functions; tools/capture_clip.ts drives the browser with them.

export type Vec = Readonly<{ x: number; y: number; z: number }>;
export type Pose = Readonly<{ eye: Vec; target: Vec }>;
export type Ground = Vec & Readonly<{ heading: number }>;
export type ClipVersion = "a" | "b";
export type Key = Readonly<{ code: "KeyW" | "KeyF"; type: "down" | "up" }>;

/** Game state that the shots follow; positions are feet or the car's base. */
export type ShotState = Readonly<{
  /** The game's own camera after the last tick (walk orbit or car chase). */
  game: Pose;
  /** The last walk camera before the player got into the car. */
  walkCam: Pose;
  player: Ground;
  car: Ground;
  /** The parked car before the drive. */
  carStart: Ground;
  /** Foot of the street sign post. */
  sign: Vec;
}>;

export const FPS = 30;
export const TICKS_PER_FRAME = 2;
export const FRAMES = 10 * FPS;

/** Keys by 60 Hz tick: walk at 5 s, release and press F at 7 s, drive from 7.5 s. */
const KEYS: readonly (Key & { tick: number })[] = [
  { tick: 300, code: "KeyW", type: "down" },
  { tick: 420, code: "KeyW", type: "up" },
  { tick: 420, code: "KeyF", type: "down" },
  { tick: 420, code: "KeyF", type: "up" },
  { tick: 450, code: "KeyW", type: "down" },
];

/** Key events for the ticks of one frame, in order. */
export function keyEvents(frame: number): Key[][] {
  return Array.from({ length: TICKS_PER_FRAME }, (_, index) =>
    KEYS.filter(({ tick }) => tick === frame * TICKS_PER_FRAME + index).map(({ code, type }) => ({
      code,
      type,
    })),
  );
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const ramp = (t: number, from: number, to: number) => clamp01((t - from) / (to - from));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Cubic ease-in-out on 0..1, clamped outside. */
export function ease(t: number): number {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2;
}

function mixVec(a: Vec, b: Vec, t: number): Vec {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
}

export function mixPose(a: Pose, b: Pose, t: number): Pose {
  return { eye: mixVec(a.eye, b.eye, t), target: mixVec(a.target, b.target, t) };
}

/** Opacity of the opening title (first second) and the closing card (last second). */
export function overlay(t: number) {
  return { title: 1 - ramp(t, 0.8, 1.1), outro: ramp(t, 9, 9.3) };
}

const GAME_FOG = 0.00165;
/** Fog density for a camera this high above the player: the game value up to 40 m. */
export function fogDensity(height: number): number {
  return GAME_FOG * Math.min(1, 40 / height);
}

/** Far clip plane for a camera this high: the game's 1400 m, more for the aerial view. */
export function farPlane(height: number): number {
  return Math.max(1400, 2 * height);
}

/** Centre of the 2.2 km slice at about street level. */
const CENTRE: Vec = { x: 0, y: 12, z: 0 };

type Aerial = Readonly<{ top: number; low: number; tilt: [number, number]; yaw: number }>;
const AERIAL: Record<ClipVersion, Aerial> = {
  // From 1900 m the 2.2 km square slice fills the frame, its edges parallel to the frame
  // (yaw 0 or -90°). The view then turns to look along the walker's heading.
  a: { top: 1900, low: 220, tilt: [0.1, 0.6], yaw: 0 },
  b: { top: 2000, low: 140, tilt: [0.05, 0.75], yaw: -Math.PI / 2 },
};

/** Look down from high above the slice towards the walker; s runs 0..1 (eased). */
function aerial(version: ClipVersion, s: number, player: Ground): Pose {
  const { top, low, tilt, yaw: start } = AERIAL[version];
  const target = mixVec(CENTRE, { ...player, y: player.y + 1.5 }, s);
  const eyeY = top * (low / top) ** s;
  const back = (eyeY - target.y) * Math.tan(lerp(tilt[0], tilt[1], s));
  const yaw = lerp(start, player.heading, s);
  return {
    eye: { x: target.x - Math.sin(yaw) * back, y: eyeY, z: target.z - Math.cos(yaw) * back },
    target,
  };
}

/** Swoop between two poses: height changes on a log scale, the rest linearly. */
function swoop(from: Pose, to: Pose, s: number): Pose {
  if (s >= 1) return to;
  const mixed = mixPose(from, to, s);
  const high = from.eye.y - from.target.y;
  const near = to.eye.y - to.target.y;
  return { ...mixed, eye: { ...mixed.eye, y: mixed.target.y + high * (near / high) ** s } };
}

const up = ({ x, y, z }: Vec, height: number): Vec => ({ x, y: y + height, z });
/** A point beside a ground pose: ahead along its heading, then to its right. */
function beside(pose: Ground, ahead: number, right: number, height: number): Vec {
  const sin = Math.sin(pose.heading);
  const cos = Math.cos(pose.heading);
  return {
    x: pose.x + ahead * sin - right * cos,
    y: pose.y + height,
    z: pose.z + ahead * cos + right * sin,
  };
}

/** View direction onto the Turnerstraße plate of the post at the Reiherweg corner (rad). */
export const SIGN_VIEW = 2.422307 + Math.PI / 2;
/** The low roadside camera of version B, relative to the parked car. */
export const DRIVE_BY = { ahead: 18, right: 2.8, height: 0.6 };

/** Where version A's swoop lands: behind the car, with the walker, the car and the sign. */
export function landing(s: ShotState): Pose {
  return { eye: beside(s.carStart, -12, 1.5, 3.5), target: beside(s.carStart, -2, 1.2, 1) };
}

function versionA(t: number, s: ShotState): Pose | undefined {
  if (t < 3) return aerial("a", ease(t / 3), s.player);
  if (t <= 5) return swoop(aerial("a", 1, s.player), landing(s), ease((t - 3) / 2));
  if (t < 5.8) return mixPose(landing(s), s.game, ease((t - 5) / 0.8));
  if (t < 7) return undefined;
  if (t < 7.6) return mixPose(s.walkCam, s.game, ease((t - 7) / 0.6));
  return undefined;
}

function versionB(t: number, s: ShotState): Pose | undefined {
  if (t < 2.4) return aerial("b", ease(t / 2.4), s.player);
  if (t < 4.6) {
    // Cut: a slow push-in arc around the street sign, the walker behind it.
    const u = ease((t - 2.4) / 2.2);
    const yaw = SIGN_VIEW + lerp(-0.4, 0, u);
    const radius = lerp(5.5, 3.2, u);
    const eye = {
      x: s.sign.x - Math.sin(yaw) * radius,
      y: s.sign.y + 1.7,
      z: s.sign.z - Math.cos(yaw) * radius,
    };
    return { eye, target: up(s.sign, 2.2) };
  }
  if (t <= 7) {
    // Cut: ahead of the car on the driver's side, looking back; the walker comes to the door.
    return { eye: beside(s.carStart, 6.5, -3, 1.5), target: beside(s.carStart, -1.5, -1.4, 1) };
  }
  if (t < 8.4) return undefined;
  // Cut: a fixed camera low at the roadside; the car drives past it.
  const { ahead, right, height } = DRIVE_BY;
  return { eye: beside(s.carStart, ahead, right, height), target: up(s.car, 0.8) };
}

/** Camera for time t in seconds, or undefined for the game's own camera. */
export function cameraAt(version: ClipVersion, t: number, state: ShotState): Pose | undefined {
  return version === "a" ? versionA(t, state) : versionB(t, state);
}
