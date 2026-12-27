// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The toy airplane of the fly mode (REQ-057): a pure flight state in fixed 60 Hz steps. It is a
 * toy, not a simulator: it hovers without input, never stalls and never crashes.
 *
 * For contacts the plane is a ball around its whole model. A step is cut into moves shorter than
 * the ball's radius. A move counts only if the ball is free at its end and got there within one
 * radius, so no wall, roof or trunk can lie between two places: the plane cannot pass through.
 *
 * Heading 0 looks along +z (south) and grows to the left; the bank is positive in a right turn.
 */
import { STEP } from "../game/walker";
import { dropPlace, gapTo, keepPlace, lastPlace, newTrail, watch, type Trail } from "./escape";
import type { Solids } from "./solids";

/** The ball around the model, in metres (the model test keeps every part inside it). */
export const PLANE_RADIUS = 1.05;
/** Full speed ahead without and with Shift (200 km/h, REQ-057), and backwards, in m/s. */
export const SPEED = 22;
export const FAST_SPEED = 200 / 3.6;
const BACK_SPEED = 8;
/** Climb and sink speed without and with Shift, in m/s. */
const CLIMB = 10;
const FAST_CLIMB = 18;
/** The plane does not climb higher above the ground than this, in metres. */
export const CEILING = 200;
/** Turn rate in rad/s at full rudder. */
const TURN = 1.6;
/** How fast the speed along the nose, the sideways slip, the climb and the turn follow, per second. */
const ALONG_RATE = 1.6;
const SLIP_RATE = 6;
const CLIMB_RATE = 5;
const TURN_RATE = 7;
const LEAN_RATE = 6;
/** Largest bank and nose angle in radians. */
const BANK = 0.75;
const PITCH = 0.5;
/** Longest move between two tested places, in metres. */
const MOVE = 0.35;
/** Contacts solved one after the other per move: enough for a corner of two walls and the ground. */
const PASSES = 10;
/** Contacts less deep than this count as free, in metres. */
const SLOP = 1e-4;
/** Share of the speed into a surface that comes back. */
const BOUNCE = 0.3;
/** A surface leaning less than this out of the vertical is in the way, not a slope to glide up. */
const STEEP = 0.5;
/** While the plane sinks, W cannot push it up a slope steeper than this: that is in the way too. */
const SINK_STEEP = 0.9;
/** A surface with less slant than this has no side to turn away to: ground or a flat ceiling. */
const LEVEL = 0.1;
/** The nose turns away from it until it points into it by less than this share. */
const FACING = 0.15;
/** Speed on the way back out of a pocket, in m/s. */
const RETREAT = 10;
/** A place this near is reached, in metres. */
const THERE = 1e-6;
/** Steps after a contact in which the plane still turns to the same side. */
const DODGE = 30;
/** Two walls touched within this many steps are a corner. */
const RECENT = 10;
/** Normals closer than this (cosine) belong to the same wall. */
const SAME = 0.95;
/** Take-off: height of the ball above the ground, clear of parked cars, and the climb after it. */
const START_HEIGHT = 2.6;
const CRUISE_HEIGHT = 12;
/** The climb ends this far above the roofs within ROOF_RANGE, at most HIGHEST_START, in metres. */
const ROOF_GAP = 3;
const ROOF_RANGE = 25;
const HIGHEST_START = 45;
/** Take-off needs free sky up to here; it is looked for in rings around the player, in metres. */
const SKY = 60;
const RING = 2;
const SEARCH = 24;
const DIRECTIONS = 12;
/** Hits slower than this do not shake the camera; this much faster shakes it fully, in m/s. */
const SOFT_HIT = 4;
const HARD_HIT = 30;

export interface PlaneInput {
  /** -1 backwards to 1 ahead, -1 left to 1 right, -1 down to 1 up. */
  readonly forward: number;
  readonly turn: number;
  readonly rise: number;
  readonly fast: boolean;
}

export const IDLE: PlaneInput = Object.freeze({ forward: 0, turn: 0, rise: 0, fast: false });

export interface PlanePose {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Nose up is positive. */
  pitch: number;
  bank: number;
}

export interface Plane extends PlanePose {
  vx: number;
  vy: number;
  vz: number;
  turnRate: number;
  /** 0 to 1: how hard the propeller works. */
  power: number;
  /** Take-off climbs by itself up to this height; -Infinity afterwards. */
  climbTo: number;
  /** Hardest hit of the last step, in m/s. */
  bump: number;
  /** What was in the way last: its direction out, the side to turn to and the steps left for it. */
  readonly dodge: { nx: number; nz: number; side: number; steps: number };
  /** The pose one step ago. */
  readonly last: PlanePose;
  /** The last free places, for the way back out of a pocket. */
  readonly trail: Trail;
}

export interface PlaneWorld {
  readonly solids: Solids;
  /** Moves a place outside the world back to its edge. */
  readonly limit?: ((spot: { x: number; z: number }) => void) | undefined;
}

export function newPlane(x: number, y: number, z: number, heading: number): Plane {
  return {
    x,
    y,
    z,
    heading,
    pitch: 0,
    bank: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    turnRate: 0,
    power: 0,
    climbTo: -Infinity,
    bump: 0,
    dodge: { nx: 0, nz: 0, side: 1, steps: 0 },
    last: { x, y, z, heading, pitch: 0, bank: 0 },
    trail: newTrail(x, y, z),
  };
}

type Normal = Pick<Solids["contact"], "nx" | "ny" | "nz">;
const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));
/** The share of a gap that is closed in one step at a rate per second. */
const share = (rate: number) => 1 - Math.exp(-rate * STEP);
const ALONG = share(ALONG_RATE);
const SLIP = share(SLIP_RATE);
const RISE = share(CLIMB_RATE);
const RUDDER = share(TURN_RATE);
const LEAN = share(LEAN_RATE);

function climbSpeed(plane: Plane, { rise, fast }: PlaneInput, groundAt: Solids["groundAt"]) {
  if (rise !== 0 || plane.y >= plane.climbTo) plane.climbTo = -Infinity;
  if (plane.climbTo > plane.y) return CLIMB;
  if (rise > 0 && plane.y - groundAt(plane.x, plane.z) > CEILING) return 0;
  return clamp(rise, 1) * (fast ? FAST_CLIMB : CLIMB);
}

/** True while W pushes the nose into what was touched last. */
function blocked({ dodge, heading }: Plane, forward: number): boolean {
  if (forward <= 0 || dodge.steps === 0) return false;
  dodge.steps--;
  return -(Math.sin(heading) * dodge.nx + Math.cos(heading) * dodge.nz) > FACING;
}

/**
 * Notes a touched wall or overhang. In a corner the side stays: the plane turns right round. Of
 * the two walls of a corner, the one counts whose way along it does not lead into the other.
 */
function remember({ dodge, heading, vy }: Plane, { nx, ny, nz }: Normal) {
  const across = Math.sqrt(nx * nx + nz * nz);
  if (ny > (vy < 0 ? SINK_STEEP : STEEP) || across < LEVEL) return;
  const same = nx * dodge.nx + nz * dodge.nz > SAME * across;
  const back = dodge.side * (nz * dodge.nx - nx * dodge.nz) < 0;
  if (dodge.steps > DODGE - RECENT && !same && back) return;
  if (dodge.steps === 0) {
    dodge.side = nz * Math.sin(heading) - nx * Math.cos(heading) < 0 ? -1 : 1;
  }
  dodge.nx = nx / across;
  dodge.nz = nz / across;
  dodge.steps = DODGE;
}

/** Turns the wishes of the player into speeds and the lean of the model. */
function steer(plane: Plane, input: PlaneInput, groundAt: Solids["groundAt"]) {
  const ahead = clamp(input.forward, 1);
  const top = input.fast ? FAST_SPEED : SPEED;
  const wish = ahead * (ahead < 0 ? BACK_SPEED : top);
  const { dodge } = plane;
  const dodging = blocked(plane, ahead);
  // The player's rudder comes first; without it the nose turns away, so that the flight goes on.
  if (dodging && input.turn !== 0) dodge.side = Math.sign(input.turn);
  const rudder = dodging && input.turn === 0 ? dodge.side : clamp(input.turn, 1);
  plane.turnRate += (rudder * TURN - plane.turnRate) * RUDDER;
  plane.heading -= plane.turnRate * STEP;
  // The course runs along the nose, and along a wall while the nose still points into it.
  const sin = dodging ? dodge.side * dodge.nz : Math.sin(plane.heading);
  const cos = dodging ? -dodge.side * dodge.nx : Math.cos(plane.heading);
  let along = plane.vx * sin + plane.vz * cos;
  let slip = plane.vx * cos - plane.vz * sin;
  along += (wish - along) * ALONG;
  slip -= slip * SLIP;
  plane.vx = along * sin + slip * cos;
  plane.vz = along * cos - slip * sin;
  plane.vy += (climbSpeed(plane, input, groundAt) - plane.vy) * RISE;

  const pace = Math.min(1, Math.abs(along) / SPEED);
  const bank = (plane.turnRate / TURN) * BANK * (0.35 + 0.65 * pace);
  const pitch = clamp(plane.vy / (12 + Math.abs(along)), PITCH);
  plane.bank += (bank - plane.bank) * LEAN;
  plane.pitch += (pitch - plane.pitch) * LEAN;
  const effort =
    0.3 + 0.7 * Math.max(Math.abs(wish) / FAST_SPEED, Math.max(0, plane.vy) / FAST_CLIMB);
  plane.power += (Math.min(1, effort) - plane.power) * LEAN;
}

const spot = { x: 0, z: 0 };
/** The edge of the world, as a wall. */
const edge = { nx: 0, ny: 0, nz: 0 };
const free = { x: 0, y: 0, z: 0 };
/** The way out of a contact; in a wedge it runs along the surface touched before. */
const out = { x: 0, y: 0, z: 0 };
const before = { nx: 0, ny: 0, nz: 0 };
/** The first surface of a wedge; zero outside of one. */
const first = { nx: 0, ny: 0, nz: 0 };
/** Two surfaces that face each other more than this leave no way out between them. */
const OPPOSED = 0.05;

/**
 * Sets `out`: the shortest way that gains one metre from the touched surface. Between two
 * surfaces that form a wedge, such as a low crown and the ground, that way keeps the distance to
 * the first one. Pushing to and fro between them would need far too many passes.
 */
function wayOut({ nx, ny, nz }: Solids["contact"]) {
  const facing = nx * before.nx + ny * before.ny + nz * before.nz;
  const rest = 1 - facing * facing;
  const wedge = facing < 0 && rest > OPPOSED;
  const keep = wedge ? 1 : 0;
  first.nx = keep * before.nx;
  first.ny = keep * before.ny;
  first.nz = keep * before.nz;
  const scale = wedge ? 1 / rest : 1;
  out.x = (nx - facing * first.nx) * scale;
  out.y = (ny - facing * first.ny) * scale;
  out.z = (nz - facing * first.nz) * scale;
  before.nx = nx;
  before.ny = ny;
  before.nz = nz;
  return wedge;
}

/** Takes the speed into the touched surface away and gives a part of it back; never adds speed. */
function bounce(plane: Plane, { nx, ny, nz }: Solids["contact"], wedge: boolean) {
  const lift = plane.vx * first.nx + plane.vy * first.ny + plane.vz * first.nz;
  plane.vx -= lift * first.nx;
  plane.vy -= lift * first.ny;
  plane.vz -= lift * first.nz;
  const into = -(plane.vx * nx + plane.vy * ny + plane.vz * nz);
  if (into <= 0) return;
  plane.bump = Math.max(plane.bump, into);
  // A soft touch slides on without a hop, and in a wedge there is no room for one.
  const back = into * (into > SOFT_HIT && !wedge ? 1 + BOUNCE : 1);
  plane.vx += back * out.x;
  plane.vy += back * out.y;
  plane.vz += back * out.z;
}

/** One move of `seconds`; false if no free place was found, then the plane stays. */
function move(plane: Plane, seconds: number, { solids, limit }: PlaneWorld): boolean {
  let x = plane.x + plane.vx * seconds;
  let y = plane.y + plane.vy * seconds;
  let z = plane.z + plane.vz * seconds;
  before.nx = before.ny = before.nz = 0;
  for (let pass = 0; pass < PASSES; pass++) {
    if (limit) {
      spot.x = x;
      spot.z = z;
      limit(spot);
      const dx = spot.x - x;
      const dz = spot.z - z;
      const gap = Math.sqrt(dx * dx + dz * dz);
      if (gap > SLOP) {
        edge.nx = dx / gap;
        edge.nz = dz / gap;
        remember(plane, edge);
        const into = Math.min(0, plane.vx * edge.nx + plane.vz * edge.nz);
        plane.vx -= into * edge.nx;
        plane.vz -= into * edge.nz;
      }
      x = spot.x;
      z = spot.z;
    }
    const depth = solids.touch(x, y, z, PLANE_RADIUS);
    if (depth <= SLOP) {
      const dx = x - plane.x;
      const dy = y - plane.y;
      const dz = z - plane.z;
      if (dx * dx + dy * dy + dz * dz > PLANE_RADIUS * PLANE_RADIUS) return false;
      free.x = x;
      free.y = y;
      free.z = z;
      if (plane.trail.back === 0) keepPlace(plane.trail, plane, free);
      plane.x = x;
      plane.y = y;
      plane.z = z;
      return true;
    }
    remember(plane, solids.contact);
    bounce(plane, solids.contact, wayOut(solids.contact));
    x += out.x * depth;
    y += out.y * depth;
    z += out.z * depth;
  }
  return false;
}

/**
 * One step on the way back out of a pocket, along the free places passed before. The nose turns
 * away from where the plane hung, and its new course leads past that place.
 */
function retreat(plane: Plane, world: PlaneWorld) {
  const { trail, dodge } = plane;
  if (gapTo(plane, lastPlace(trail)) < THERE) dropPlace(trail);
  const place = lastPlace(trail);
  const gap = gapTo(plane, place);
  if (gap < THERE) {
    // Nothing is left of the way: the flight goes on from here.
    trail.back = 0;
    return;
  }
  const pace = Math.min(RETREAT, gap / STEP) / gap;
  const vx = (place.x - plane.x) * pace;
  const vz = (place.z - plane.z) * pace;
  plane.vx = vx;
  plane.vy = (place.y - plane.y) * pace;
  plane.vz = vz;
  if (!move(plane, STEP, world) || gapTo(plane, place) >= gap) {
    // The place itself is free and less than one radius away.
    plane.x = place.x;
    plane.y = place.y;
    plane.z = place.z;
  }
  trail.back = Math.max(0, trail.back - pace * gap * STEP);
  const across = Math.sqrt(vx * vx + vz * vz);
  dodge.steps = DODGE;
  if (across > 1) {
    dodge.nx = vx / across;
    dodge.nz = vz / across;
  }
}

/** One fixed step of the flight. */
export function stepPlane(plane: Plane, input: PlaneInput, world: PlaneWorld): void {
  const { last } = plane;
  last.x = plane.x;
  last.y = plane.y;
  last.z = plane.z;
  last.heading = plane.heading;
  last.pitch = plane.pitch;
  last.bank = plane.bank;
  plane.bump = 0;
  world.solids.prepare(plane.x, plane.z);
  steer(plane, input, world.solids.groundAt);
  watch(plane.trail, plane, clamp(input.forward, 1));
  if (plane.trail.back > 0) {
    retreat(plane, world);
    return;
  }
  const speed = Math.sqrt(plane.vx ** 2 + plane.vy ** 2 + plane.vz ** 2);
  // A bounce never adds speed, so the moves stay short after a hit too.
  const moves = Math.max(1, Math.ceil((speed * STEP) / MOVE));
  for (let i = 0; i < moves; i++) {
    if (move(plane, STEP / moves, world)) continue;
    plane.bump = Math.max(plane.bump, speed);
    plane.vx = 0;
    plane.vy = 0;
    plane.vz = 0;
    plane.climbTo = -Infinity;
    return;
  }
}

/** The pose between the last two steps, written to `pose`. */
export function blendPlane(plane: Plane, between: number, pose: PlanePose): PlanePose {
  const { last } = plane;
  pose.x = last.x + (plane.x - last.x) * between;
  pose.y = last.y + (plane.y - last.y) * between;
  pose.z = last.z + (plane.z - last.z) * between;
  pose.heading = last.heading + (plane.heading - last.heading) * between;
  pose.pitch = last.pitch + (plane.pitch - last.pitch) * between;
  pose.bank = last.bank + (plane.bank - last.bank) * between;
  return pose;
}

/** Strength 0 to 1 of the camera shake after a hit at `speed` m/s. */
export function bumpStrength(speed: number): number {
  return Math.min(1, Math.max(0, (speed - SOFT_HIT) / (HARD_HIT - SOFT_HIT)));
}

/** True if the ball can rise from `y` to the open sky; then it is not inside a house either. */
function openSky(solids: Solids, x: number, y: number, z: number): boolean {
  for (let height = 0; height <= SKY; height += PLANE_RADIUS / 2) {
    if (solids.touch(x, y + height, z, PLANE_RADIUS) > SLOP) return false;
  }
  return true;
}

/**
 * A plane that takes off at the player. Under a tree or a roof it starts at the nearest place
 * with free sky within SEARCH metres, else above the tree tops or the roof.
 */
export function launchPlane(from: { x: number; z: number }, heading: number, world: PlaneWorld) {
  const { solids, limit } = world;
  const start = (x: number, y: number, z: number) => {
    const plane = newPlane(x, y, z, heading);
    const ground = solids.groundAt(x, z);
    const roofs = solids.roofTop(x, z, ROOF_RANGE) + PLANE_RADIUS + ROOF_GAP;
    plane.climbTo = Math.min(ground + HIGHEST_START, Math.max(ground + CRUISE_HEIGHT, roofs));
    return plane;
  };
  for (let ring = 0; ring <= SEARCH; ring += RING) {
    for (let i = 0; i < (ring === 0 ? 1 : DIRECTIONS); i++) {
      const angle = heading + (2 * Math.PI * i) / DIRECTIONS;
      const place = { x: from.x + ring * Math.sin(angle), z: from.z + ring * Math.cos(angle) };
      limit?.(place);
      const { x, z } = place;
      solids.prepare(x, z);
      const y = solids.groundAt(x, z) + START_HEIGHT;
      if (openSky(solids, x, y, z)) return start(x, y, z);
    }
  }
  const { x, z } = from;
  const top = Math.max(solids.treeTop(x, z), solids.roofTop(x, z, 2 * PLANE_RADIUS));
  return start(x, top + 2 * PLANE_RADIUS, z);
}
