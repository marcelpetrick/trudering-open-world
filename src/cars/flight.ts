// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-039: a traffic car rammed by the player's car, as one rigid box with real gravity (A-36).
 * Fixed 60 Hz steps: position, velocity, orientation quaternion and angular velocity. The
 * eight box corners touch the ground with friction and bounce; walls, houses and trunks stop
 * the footprint through a callback (the car collision grid in the game). Every quantity here is
 * per unit mass. There are two rules for the push of a hit: a traffic car takes it by the real
 * masses (strikeBody in impact.ts, REQ-068), and only a parked car by the older rule for two equal
 * cars (pushBody below, REQ-059). No three.js: wrecks.ts draws the result. A post in the way is
 * knocked over by the A-38 rules of the player's car (REQ-041); a broken one gives way.
 */
import type { GaveWay } from "../car/breakThrough";
import { POST_KEEP } from "../car/collision";

export const FLIGHT_STEP = 1 / 60;
export const GRAVITY = 9.81;
/** Share of the closing speed that bounces back when a parked car is hit (pushBody). */
export const RESTITUTION = 0.3;
/** Below this hit speed (km/h) the car is shoved and turns only a little. */
export const SHOVE_KMH = 30;
/** From this hit speed (km/h) a side hit lifts the car: it flies and rolls over. */
export const LIFT_KMH = 60;
/** The boost on lift and spin grows from 1 at LIFT_KMH to MAX_BOOST at BOOST_FULL_KMH. */
export const BOOST_FULL_KMH = 150;
export const MAX_BOOST = 1.8;
/** A flying car lands at most this far (m) from where it was hit. */
export const MAX_THROW = 60;
/** A body that has not settled after this long (s) is laid down on its nearest face. */
export const MAX_FLIGHT_SECONDS = 12;
/** Share of MAX_THROW that the ballistic range of the centre may reach (see capThrow). */
const THROW_REACH = 0.8;
/** A push within 45° of the car's side axis is a side hit. */
const SIDE_HIT = Math.SQRT1_2;
/** Share of the physical turn of a hit below SHOVE_KMH. */
const SHOVE_SPIN = 0.35;
/** Upward speed and roll rate (rad/s) per m/s of push in a lifting side hit, before the boost. */
const LIFT_SHARE = 0.3;
const ROLL_SHARE = 0.2;
/** The fastest turn (rad/s) about the vertical that a hit gives. */
const MAX_YAW_RATE = 8;
/** Bounce on the ground, and the landing speed (m/s) below which there is none. */
const GROUND_BOUNCE = 0.15;
const BOUNCE_SPEED = 1;
/** Friction on the wheels along and across the car, and of the body (roof, side) on asphalt. */
const ROLL_FRICTION = 0.45;
const SIDE_FRICTION = 0.9;
/** Share of the friction on the ground while a vehicle presses the car along (REQ-068). */
const PRESSED_GRIP = 0.2;
const BODY_FRICTION = 0.7;
/**
 * A car that a vehicle presses against a thing for SQUEEZE_SECONDS breaks it as a hit of SQUEEZE_SPEED
 * (m/s, 26 km/h) does: posts, fences and parked cars give way, trees and houses hold (REQ-068).
 */
export const SQUEEZE_SECONDS = 0.5;
export const SQUEEZE_SPEED = 26 / 3.6;
/** At most so many things give way to one car in one step. */
const MAX_BREAKS = 3;
/** Share of the turn kept when the body (not the wheels) lands hard. */
const CRUMPLE = 0.8;
/** A body whose up axis points higher than this stands on its wheels. */
const WHEELS_UP = 0.7;
/** Bounce at a wall, and the share of the speed along it and of the turn that is kept. */
const WALL_BOUNCE = 0.2;
const WALL_KEEP = 0.7;
/** A slower touch of a wall (m/s) is not reported: a car that leans on it hits it once (REQ-068). */
const SOFT = 1.5;
/** Height (m) of a bumper above the lower edge of the car, where it touches a wall. */
const BUMPER = 0.55;
/** Turn damping in the air, 1/s. */
const AIR_DAMPING = 0.1;
/** Corners closer to the ground than this (m) touch it. */
const CONTACT_SLOP = 0.01;
const CONTACT_PASSES = 3;
/** A body touching the ground slower than these (m/s, rad/s) for REST_SECONDS settles. */
const REST_SPEED = 0.25;
const REST_SPIN = 0.4;
const REST_SECONDS = 0.4;
/** Contacts this fast (m/s) are reported: a landing or a scrape with sparks. */
const LANDING_SPEED = 2;
const SCRAPE_SPEED = 2;

export type Face = "wheels" | "side" | "roof";
type Vec3 = [number, number, number];

export interface Body {
  /** Centre of the box. */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Orientation: the box faces +z and its roof is +y at the identity. */
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  /** Angular velocity in the world frame, rad/s. */
  wx: number;
  wy: number;
  wz: number;
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** kg (REQ-068) */
  readonly mass: number;
  /** Seconds left in which a vehicle presses it along: the ground then holds it only a little. */
  pressed: number;
  /** Seconds of contact with a wall in this press. */
  squeezed: number;
  /** Seconds since the body was made, and since it was slow on the ground. */
  time: number;
  still: number;
  resting: boolean;
  /** Highest lift of the lowest corner above the ground, in m. */
  peak: number;
  /** The face it lies on (wheels while it moves upright). */
  face: Face;
}

export interface FlightEvent {
  readonly kind: "ground" | "wall" | "scrape";
  /** World point of the contact. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Speed into the ground or wall, or the sliding speed of a scrape, in m/s. */
  readonly speed: number;
  /** For a wall: its unit normal towards the body. */
  readonly normal?: readonly [number, number];
}

export interface Pose2 {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

/** What became of a post that a body hit (as HitOutcome in street/posts.ts). */
export type PostOutcome = "none" | "bent" | "broken";

/** A body hits a post: the contact point, the normal towards the body, m/s into it, unit travel. */
export interface PostHit {
  readonly point: readonly [number, number];
  readonly normal: readonly [number, number];
  readonly speed: number;
  readonly travel: readonly [number, number];
}

/** Where a body stops at a wall (see FlightWorld.wall). */
export interface Stop {
  readonly x: number;
  readonly z: number;
  readonly normal: readonly [number, number];
  readonly post?: readonly [number, number];
  readonly point?: readonly [number, number];
  readonly strike?: (body: Body, speed: number) => GaveWay | undefined;
}

export interface FlightWorld {
  groundAt: (x: number, z: number) => number;
  /**
   * The footprint moved from `from` to `to` in this step. Returns the freed centre and the unit
   * wall normal towards the body when it ran into a wall, else undefined. `post` is the contact
   * point when the obstacle is a post. `strike` hits any other obstacle, touched at `point`,
   * with a speed into it (m/s); it returns what the hit costs when the obstacle breaks (REQ-068).
   */
  wall?: (
    from: Pose2,
    to: Pose2 & { readonly halfLength?: number; readonly halfWidth?: number },
  ) => Stop | undefined;
  /** REQ-041: knocks the post over by A-38; a broken post must leave the way of `wall`. */
  knock?: (hit: PostHit) => PostOutcome;
}

/** A hit on the body: where (world x, z), the unit normal from the body towards the hitter. */
export interface Push {
  readonly point: readonly [number, number];
  readonly normal: readonly [number, number];
  /** Closing speed along the normal in m/s. */
  readonly closing: number;
}

function rotate(body: Body, x: number, y: number, z: number, inverse = false): Vec3 {
  const { qw } = body;
  const qx = inverse ? -body.qx : body.qx;
  const qy = inverse ? -body.qy : body.qy;
  const qz = inverse ? -body.qz : body.qz;
  // v + 2w(q × v) + 2q × (q × v)
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [
    x + qw * tx + (qy * tz - qz * ty),
    y + qw * ty + (qz * tx - qx * tz),
    z + qw * tz + (qx * ty - qy * tx),
  ];
}

/** Moment of inertia per unit mass about each box axis. */
function inertia(body: Body): Vec3 {
  const w = 2 * body.halfWidth;
  const h = 2 * body.halfHeight;
  const l = 2 * body.halfLength;
  return [(h * h + l * l) / 12, (w * w + l * l) / 12, (w * w + h * h) / 12];
}

/** The inverse inertia tensor applied to a world vector. */
function turnPer(body: Body, v: Vec3): Vec3 {
  const local = rotate(body, v[0], v[1], v[2], true);
  const [ix, iy, iz] = inertia(body);
  return rotate(body, local[0] / ix, local[1] / iy, local[2] / iz);
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: Vec3, b: Vec3) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Applies the impulse j (per unit mass) at the offset r from the centre. */
function apply(body: Body, r: Vec3, j: Vec3) {
  body.vx += j[0];
  body.vy += j[1];
  body.vz += j[2];
  const turn = turnPer(body, cross(r, j));
  body.wx += turn[0];
  body.wy += turn[1];
  body.wz += turn[2];
}

/** Velocity of the body point at the offset r. */
function pointVelocity(body: Body, r: Vec3): Vec3 {
  const spin = cross([body.wx, body.wy, body.wz], r);
  return [body.vx + spin[0], body.vy + spin[1], body.vz + spin[2]];
}

/** Inverse effective mass of the body point at r along the unit direction n. */
function reluctance(body: Body, r: Vec3, n: Vec3) {
  return 1 + dot(n, cross(turnPer(body, cross(r, n)), r));
}

/** The boost on lift and spin (A-36). */
export function boost(kmh: number): number {
  const share = (kmh - LIFT_KMH) / (BOOST_FULL_KMH - LIFT_KMH);
  return 1 + (MAX_BOOST - 1) * Math.min(1, Math.max(0, share));
}

/** A car standing on the ground at the pose, moving forwards at `speed` m/s. */
export function createBody(
  pose: Pose2 & { readonly speed: number },
  shape: {
    readonly length: number;
    readonly width: number;
    readonly height: number;
    readonly mass: number;
  },
  groundY: number,
): Body {
  return {
    x: pose.x,
    y: groundY + shape.height / 2,
    z: pose.z,
    vx: Math.sin(pose.heading) * pose.speed,
    vy: 0,
    vz: Math.cos(pose.heading) * pose.speed,
    qx: 0,
    qy: Math.sin(pose.heading / 2),
    qz: 0,
    qw: Math.cos(pose.heading / 2),
    wx: 0,
    wy: 0,
    wz: 0,
    halfLength: shape.length / 2,
    halfWidth: shape.width / 2,
    halfHeight: shape.height / 2,
    mass: shape.mass,
    pressed: 0,
    squeezed: 0,
    time: 0,
    still: 0,
    resting: false,
    peak: 0,
    face: "wheels",
  };
}

/** Heading of the footprint (0 faces +z); from the side axis while the nose points up. */
export function bodyHeading(body: Body): number {
  const [fx, , fz] = rotate(body, 0, 0, 1);
  if (Math.hypot(fx, fz) >= 0.3) return Math.atan2(fx, fz);
  const [rx, , rz] = rotate(body, 1, 0, 0);
  return Math.atan2(rx, rz) - Math.PI / 2;
}

/** The footprint of the box on the ground, as an oriented rectangle. */
export function bodyBox(body: Body) {
  const heading = bodyHeading(body);
  const along: Vec3 = [Math.sin(heading), 0, Math.cos(heading)];
  const across: Vec3 = [Math.cos(heading), 0, -Math.sin(heading)];
  const axes: [Vec3, number][] = [
    [rotate(body, 1, 0, 0), body.halfWidth],
    [rotate(body, 0, 1, 0), body.halfHeight],
    [rotate(body, 0, 0, 1), body.halfLength],
  ];
  const reach = (direction: Vec3) =>
    axes.reduce((sum, [axis, half]) => sum + half * Math.abs(dot(axis, direction)), 0);
  return { x: body.x, z: body.z, heading, halfLength: reach(along), halfWidth: reach(across) };
}

/** World offsets of the eight corners from the centre, and whether each is a bottom corner. */
function corners(body: Body): { r: Vec3; bottom: boolean }[] {
  const found: { r: Vec3; bottom: boolean }[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const r = rotate(body, sx * body.halfWidth, sy * body.halfHeight, sz * body.halfLength);
        found.push({ r, bottom: sy < 0 });
      }
    }
  }
  return found;
}

/** Height of the lowest corner above the ground under it (negative: below). */
export function bottomHeight(body: Body, groundAt: (x: number, z: number) => number): number {
  let lowest = Infinity;
  for (const { r } of corners(body)) {
    lowest = Math.min(lowest, body.y + r[1] - groundAt(body.x + r[0], body.z + r[2]));
  }
  return lowest;
}

/** A world point in the frame of the body (centre at the origin, facing +z). */
export function toBodyFrame(body: Body, x: number, y: number, z: number): Vec3 {
  return rotate(body, x - body.x, y - body.y, z - body.z, true);
}

/** A point of the body frame in the world. */
export function fromBodyFrame(body: Body, x: number, y: number, z: number): Vec3 {
  const [wx, wy, wz] = rotate(body, x, y, z);
  return [body.x + wx, body.y + wy, body.z + wz];
}

/** Speed [x, z] in m/s of the body where it is at the ground point (x, z), with its turn. */
export function pointSpeed(body: Body, x: number, z: number): [number, number] {
  return [body.vx + body.wy * (z - body.z), body.vz - body.wy * (x - body.x)];
}

/** Moment of inertia per unit mass about the vertical. */
export function yawInertia(body: Body): number {
  const [ax, ay, az] = rotate(body, 0, 1, 0, true);
  const [ix, iy, iz] = inertia(body);
  return ix * ax * ax + iy * ay * ay + iz * az * az;
}

/**
 * Lowers a throw so that it lands within MAX_THROW: the ballistic range R of the centre becomes
 * L × tanh(R / L) with L = THROW_REACH × MAX_THROW, so a faster hit still goes farther. The
 * margin covers the corners and the turn of the body.
 */
function capThrow(body: Body) {
  if (body.vy <= 0) return;
  const range = (Math.hypot(body.vx, body.vz) * 2 * body.vy) / GRAVITY;
  const reach = THROW_REACH * MAX_THROW;
  const limited = reach * Math.tanh(range / reach);
  const scale = Math.sqrt(limited / range);
  body.vx *= scale;
  body.vy *= scale;
  body.vz *= scale;
}

/**
 * The hit of an equal car on a parked car (street/shoved.ts): the body takes over its push, turns
 * about the contact, and a side hit of LIFT_KMH or more lifts and rolls it (A-36). Returns the impulse per unit mass; the
 * hitter gets the same impulse the other way.
 */
export function pushBody(body: Body, push: Push): number {
  const closing = Math.max(0, push.closing);
  if (closing === 0) return 0;
  const kmh = closing * 3.6;
  const dx = -push.normal[0];
  const dz = -push.normal[1];
  const rx = push.point[0] - body.x;
  const rz = push.point[1] - body.z;
  // The turning arm about the vertical: (r × d) along +y.
  const arm = rz * dx - rx * dz;
  const yaw = yawInertia(body);
  const impulse = ((1 + RESTITUTION) * closing) / (2 + (arm * arm) / yaw);
  body.vx += impulse * dx;
  body.vz += impulse * dz;
  const spin = (kmh < SHOVE_KMH ? SHOVE_SPIN : 1) * boost(kmh);
  turnBody(body, (spin * arm * impulse) / yaw);
  tumble(body, kmh, impulse, dx, dz);
  body.resting = false;
  body.still = 0;
  return impulse;
}

/** Adds to the turn (rad/s) about the vertical, up to the fastest one that a hit gives. */
export function turnBody(body: Body, change: number): void {
  body.wy = Math.min(MAX_YAW_RATE, Math.max(-MAX_YAW_RATE, body.wy + change));
}

/**
 * A side hit of LIFT_KMH or more lifts the body and rolls it over (A-36): `impulse` per unit mass
 * along the unit direction (dx, dz).
 */
export function tumble(body: Body, kmh: number, impulse: number, dx: number, dz: number): void {
  const heading = bodyHeading(body);
  const side = Math.abs(dx * Math.cos(heading) - dz * Math.sin(heading));
  if (kmh >= LIFT_KMH - 1e-9 && side >= SIDE_HIT) {
    const lively = boost(kmh);
    body.vy += LIFT_SHARE * impulse * lively;
    // Tripped over its wheels, the roof moves on along the push: a turn about up × push.
    const roll = ROLL_SHARE * impulse * lively * side;
    body.wx += roll * dz;
    body.wz -= roll * dx;
    capThrow(body);
  }
}

/** So fast (m/s) at most a car that stays on its wheels hops. */
const HOP = 0.5;
/** So far (rad) at most it leans more than the ground, and a pressed one, which is only sheet. */
const LEAN = 0.1;
export const PRESSED_LEAN = 0.02;
/** It leans with the ground up to this slope (rad): over an edge it does not turn over. */
const STEEPEST = 0.35;
/** Held there and slower than this (m/s), it is so much (s) nearer to the forced rest in each step. */
const HANGS = 0.5;
const HANG_SECONDS = 0.2;

/** The height of the ground at the corners: front left, front right, rear left, rear right. */
function groundUnder(body: Body, groundAt: FlightWorld["groundAt"]) {
  const { x, z, halfLength, halfWidth } = body;
  const heading = bodyHeading(body);
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  /** 1 or -1 ahead, and 1 or -1 to the left. */
  const at = (ahead: number, left: number) => {
    const [along, aside] = [ahead * halfLength, left * halfWidth];
    return groundAt(x + along * sin + aside * cos, z + along * cos - aside * sin);
  };
  return [at(1, 1), at(1, -1), at(-1, 1), at(-1, -1)] as const;
}

/** Tips a car that stands level so that it lies on the ground, but never more than STEEPEST. */
function leanOnGround(body: Body, groundAt: FlightWorld["groundAt"]): void {
  const { qy, qw, halfLength, halfWidth } = body;
  const [a, b, c, d] = groundUnder(body, groundAt);
  const along = (a + b - c - d) / (4 * halfLength);
  const across = (a + c - b - d) / (4 * halfWidth);
  const slope = Math.hypot(along, across);
  if (slope === 0) return;
  // Half the turn from level to the ground, about an axis that lies level in the car.
  const half = Math.min(STEEPEST, Math.atan(slope)) / 2;
  const [pitch, roll] = [(-along / slope) * Math.sin(half), (across / slope) * Math.sin(half)];
  const keep = Math.cos(half);
  Object.assign(body, {
    ...{ qx: qw * pitch + qy * roll, qy: qy * keep },
    ...{ qz: qw * roll - qy * pitch, qw: qw * keep },
  });
}

/**
 * REQ-059, REQ-082: the car slides and turns, but does not roll over. One that leans too far is held
 * there. Any other keeps its lean, so on a slope it lies on the ground, grips it and comes to rest.
 */
export function keepUpright(body: Body, groundAt: FlightWorld["groundAt"], lean = LEAN): void {
  Object.assign(body, { vy: Math.min(HOP, body.vy), face: "wheels" });
  const { halfLength, halfWidth } = body;
  const [a, b, c, d] = groundUnder(body, groundAt);
  const along = Math.max(Math.abs(a - c), Math.abs(b - d)) / (2 * halfLength);
  const across = Math.max(Math.abs(a - b), Math.abs(c - d)) / (2 * halfWidth);
  const steep = Math.atan(Math.hypot(along, across));
  const most = lean + Math.min(STEEPEST, steep);
  const tilt = Math.acos(Math.min(1, rotate(body, 0, 1, 0)[1]));
  if (tilt <= most) return;
  stand(body, most / tilt);
  // Held and slow, it hangs over an edge: it soon rests there.
  if (Math.hypot(body.vx, body.vz) < HANGS) body.time += HANG_SECONDS;
}

/** Puts the car on its wheels, with this share of its lean. */
export function stand(body: Body, share = 0): void {
  const half = bodyHeading(body) / 2;
  const [qy, qw] = [Math.sin(half), Math.cos(half)];
  const same = body.qy * qy + body.qw * qw < 0 ? -share : share;
  const next = [
    same * body.qx,
    same * body.qy + (1 - share) * qy,
    same * body.qz,
    same * body.qw + (1 - share) * qw,
  ] as const;
  const length = Math.hypot(...next);
  const [ax, ay, az, aw] = next;
  Object.assign(body, {
    ...{ qx: ax / length, qy: ay / length, qz: az / length, qw: aw / length },
    ...{ wx: 0, wz: 0, face: "wheels" },
  });
}

/** Lays the body flat on its nearest face, at rest. */
function settle(body: Body, groundAt: (x: number, z: number) => number) {
  const heading = bodyHeading(body);
  const up = rotate(body, 0, 1, 0);
  const right = rotate(body, 1, 0, 0);
  const face: Face = up[1] >= 0.5 ? "wheels" : up[1] <= -0.5 ? "roof" : "side";
  // Heading about +y, then a roll about the car's length: 0, a quarter or half a turn.
  const roll =
    face === "wheels" ? 0 : face === "roof" ? Math.PI : right[1] > 0 ? Math.PI / 2 : -Math.PI / 2;
  const h = heading / 2;
  const r = roll / 2;
  body.qx = Math.sin(h) * Math.sin(r);
  body.qy = Math.sin(h) * Math.cos(r);
  body.qz = Math.cos(h) * Math.sin(r);
  body.qw = Math.cos(h) * Math.cos(r);
  body.vx = 0;
  body.vy = 0;
  body.vz = 0;
  body.wx = 0;
  body.wy = 0;
  body.wz = 0;
  if (face === "wheels") leanOnGround(body, groundAt);
  body.y -= bottomHeight(body, groundAt);
  body.face = face;
  body.resting = true;
}

/** Ground contacts of one pass; returns the fastest landing and scrape of the first pass. */
function touchGround(body: Body, groundAt: (x: number, z: number) => number, first: boolean) {
  let landing: FlightEvent | undefined;
  let scrape: FlightEvent | undefined;
  let touched = false;
  const upright = rotate(body, 0, 1, 0)[1] > WHEELS_UP;
  const hold = body.pressed > 0 ? PRESSED_GRIP : 1;
  const heading = bodyHeading(body);
  const along: Vec3 = [Math.sin(heading), 0, Math.cos(heading)];
  const across: Vec3 = [Math.cos(heading), 0, -Math.sin(heading)];
  for (const { r, bottom } of corners(body)) {
    const x = body.x + r[0];
    const z = body.z + r[2];
    const y = body.y + r[1];
    if (y - groundAt(x, z) > CONTACT_SLOP) continue;
    touched = true;
    const into = pointVelocity(body, r)[1];
    if (into >= 0) continue;
    const target = first && into < -BOUNCE_SPEED ? -GROUND_BOUNCE * into : 0;
    const push = (target - into) / reluctance(body, r, [0, 1, 0]);
    apply(body, r, [0, push, 0]);
    const wheels = upright && bottom;
    if (first && -into >= LANDING_SPEED) {
      if (!landing || -into > landing.speed) landing = { kind: "ground", x, y, z, speed: -into };
      // The body crumples where it lands on its roof, side or a corner and loses its turn.
      if (!wheels) {
        body.wx *= CRUMPLE;
        body.wy *= CRUMPLE;
        body.wz *= CRUMPLE;
      }
    }
    const slide = pointVelocity(body, r);
    const sliding = Math.hypot(slide[0], slide[2]);
    if (first && !wheels && sliding >= SCRAPE_SPEED && (!scrape || sliding > scrape.speed)) {
      scrape = { kind: "scrape", x, y, z, speed: sliding };
    }
    // Wheels roll along the car and grip across it; a body on its side or roof slides.
    const directions: [Vec3, number][] = wheels
      ? [
          [along, hold * ROLL_FRICTION],
          [across, hold * SIDE_FRICTION],
        ]
      : sliding > 0
        ? [[[slide[0] / sliding, 0, slide[2] / sliding], hold * BODY_FRICTION]]
        : [];
    for (const [direction, friction] of directions) {
      const speed = dot(pointVelocity(body, r), direction);
      const limit = friction * push;
      const grip = Math.min(limit, Math.max(-limit, -speed / reluctance(body, r, direction)));
      apply(body, r, [direction[0] * grip, 0, direction[2] * grip]);
    }
  }
  return { touched, landing, scrape };
}

function integrate(body: Body) {
  body.x += body.vx * FLIGHT_STEP;
  body.y += body.vy * FLIGHT_STEP;
  body.z += body.vz * FLIGHT_STEP;
  const { wx, wy, wz, qx, qy, qz, qw } = body;
  const half = FLIGHT_STEP / 2;
  const nx = qx + half * (wx * qw + wy * qz - wz * qy);
  const ny = qy + half * (wy * qw + wz * qx - wx * qz);
  const nz = qz + half * (wz * qw + wx * qy - wy * qx);
  const nw = qw - half * (wx * qx + wy * qy + wz * qz);
  const length = Math.hypot(nx, ny, nz, nw);
  body.qx = nx / length;
  body.qy = ny / length;
  body.qz = nz / length;
  body.qw = nw / length;
}

/** What the body loses at a thing that breaks, and where; undefined when the thing holds. */
function giveWay(body: Body, { knock }: FlightWorld, stop: Stop, speed: number) {
  const { post, point, normal, strike } = stop;
  if (point && strike) {
    const gave = strike(body, speed);
    return gave && { ...gave, at: point };
  }
  if (!post || !knock) return undefined;
  const fast = Math.hypot(body.vx, body.vz);
  const travel = [body.vx / fast, body.vz / fast] as const;
  const broken = knock({ point: post, normal, speed, travel }) === "broken";
  return broken ? { keep: POST_KEEP, impact: speed, at: post } : undefined;
}

/** Where the body touches a wall: the contact, or the edge of its footprint towards the wall. */
function touchedAt(body: Body, { point, post, normal: [nx, nz] }: Stop) {
  const contact = point ?? post;
  if (contact) return contact;
  const { heading, halfLength, halfWidth } = bodyBox(body);
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const reach =
    halfLength * Math.abs(sin * nx + cos * nz) + halfWidth * Math.abs(cos * nx - sin * nz);
  return [body.x - nx * reach, body.z - nz * reach] as const;
}

/**
 * Stops the footprint at a wall: it bounces back a little and slides on along it. A post it
 * runs into is knocked; a broken post gives way, and the body keeps POST_KEEP of its speed as
 * the player's car does, and nothing else gives way in that step. Of all other things that break,
 * up to MAX_BREAKS give way in a step (REQ-068).
 */
function hitWall(body: Body, world: FlightWorld, from: Pose2, left = MAX_BREAKS): FlightEvent[] {
  const freed = world.wall?.(from, bodyBox(body));
  if (!freed) return [];
  const [nx, nz] = freed.normal;
  const into = body.vx * nx + body.vz * nz;
  let [hitter, speed] = [body, -into];
  if (body.squeezed >= SQUEEZE_SECONDS) {
    [hitter, speed] = [
      { ...body, vx: -nx * SQUEEZE_SPEED, vz: -nz * SQUEEZE_SPEED },
      SQUEEZE_SPEED,
    ];
  }
  const gave = left > 0 && speed > 0 ? giveWay(hitter, world, freed, speed) : undefined;
  if (hitter !== body) body.squeezed = 0;
  if (gave) {
    body.vx *= gave.keep;
    body.vz *= gave.keep;
    const [x, z] = gave.at;
    const { normal } = freed;
    const event: FlightEvent = { kind: "wall", x, y: body.y, z, speed: gave.impact, normal };
    return [event, ...hitWall(body, world, from, freed.post ? 0 : left - 1)];
  }
  body.x = freed.x;
  body.z = freed.z;
  if (body.pressed > 0) body.squeezed += FLIGHT_STEP;
  if (into >= 0) return [];
  const tx = body.vx - into * nx;
  const tz = body.vz - into * nz;
  body.vx = WALL_KEEP * tx - WALL_BOUNCE * into * nx;
  body.vz = WALL_KEEP * tz - WALL_BOUNCE * into * nz;
  body.wx *= WALL_KEEP;
  body.wy *= WALL_KEEP;
  body.wz *= WALL_KEEP;
  if (-into < SOFT) return [];
  const [x, z] = touchedAt(body, freed);
  const y = body.y - body.halfHeight + BUMPER;
  return [{ kind: "wall", x, y, z, speed: -into, normal: freed.normal }];
}

/** One fixed step of the flight; returns the landings, wall hits and scrapes in it. */
export function stepBody(body: Body, world: FlightWorld): FlightEvent[] {
  if (body.resting) return [];
  const events: FlightEvent[] = [];
  const from = bodyBox(body);
  body.vy -= GRAVITY * FLIGHT_STEP;
  let touched = false;
  for (let pass = 0; pass < CONTACT_PASSES; pass++) {
    const contact = touchGround(body, world.groundAt, pass === 0);
    touched ||= contact.touched;
    if (contact.landing) events.push(contact.landing);
    if (contact.scrape) events.push(contact.scrape);
  }
  if (!touched) {
    const damping = Math.exp(-AIR_DAMPING * FLIGHT_STEP);
    body.wx *= damping;
    body.wy *= damping;
    body.wz *= damping;
  }
  integrate(body);
  const lift = bottomHeight(body, world.groundAt);
  if (lift < 0) body.y -= lift;
  body.peak = Math.max(body.peak, lift);
  events.push(...hitWall(body, world, from));
  body.time += FLIGHT_STEP;
  body.pressed = Math.max(0, body.pressed - FLIGHT_STEP);
  if (body.pressed === 0) body.squeezed = 0;
  const slow =
    Math.hypot(body.vx, body.vy, body.vz) < REST_SPEED &&
    Math.hypot(body.wx, body.wy, body.wz) < REST_SPIN;
  body.still = touched && slow ? body.still + FLIGHT_STEP : 0;
  if (body.still >= REST_SECONDS - 1e-9 || body.time >= MAX_FLIGHT_SECONDS - 1e-9) {
    settle(body, world.groundAt);
  }
  return events;
}
