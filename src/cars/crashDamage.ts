// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: what a hit breaks on a traffic car, by its place and its speed (A-68): bumpers hang and
 * fall off, lamps and hub caps go, a very hard one tears off a wheel or a door (REQ-082), and a hard
 * hit on the front makes the engine steam. Pure state;
 * wrecks.ts, looseParts.ts and steam.ts show it.
 */

export type Bumper = "on" | "hanging" | "lost";

export interface CarDamage {
  /** The front one and the rear one. */
  readonly bumpers: [Bumper, Bumper];
  /** The side on which a hanging bumper still holds: 1 left, -1 right. */
  readonly hinges: [number, number];
  /** Broken lamps and lost hub caps: front left, front right, rear left, rear right. */
  readonly lamps: [boolean, boolean, boolean, boolean];
  readonly caps: [boolean, boolean, boolean, boolean];
  /** Lost wheels, in the same order, and lost front doors: left, right (REQ-082). */
  readonly wheels: [boolean, boolean, boolean, boolean];
  readonly doors: [boolean, boolean];
  /** The speeds of all hits in km/h, added up. */
  wear: number;
  /** Steam from the engine, 0 to 1. */
  steam: number;
}

/** A hit in the frame of the car: x to the left, z ahead of its middle (m). */
export interface PartHit {
  readonly x: number;
  readonly z: number;
  readonly kmh: number;
}

/** From these speeds (km/h) a lamp or both lamps of an end break, a bumper hangs or falls off. */
const LAMP_KMH = 12;
const LAMPS_KMH = 25;
const HANG_KMH = 15;
const LOSE_KMH = 45;
/** From this speed a hit beside a wheel takes its hub cap. */
const CAP_KMH = 25;
/** From these speeds a hit into the side tears off the wheel or the front door there. */
const WHEEL_KMH = 60;
const DOOR_KMH = 50;
/** Where the axles and the front doors are, as shares of the half length. */
const AXLE = [0.42, 0.82] as const;
const DOOR = [-0.2, 0.42] as const;
/** A hit on the front steams from here on, and fully this much faster. */
const STEAM_KMH = 30;
const STEAM_SPAN = 50;
/** A hit this near (m) to an end or a side counts there; between the lamps it breaks both. */
const END = 0.7;
const SIDE = 0.35;
const MIDDLE = 0.35;
/** A car drives on with at most this much wear and steam. */
const DRIVES_WEAR = 80;
const DRIVES_STEAM = 0.6;

export function newDamage(): CarDamage {
  return {
    bumpers: ["on", "on"],
    hinges: [1, 1],
    lamps: [false, false, false, false],
    caps: [false, false, false, false],
    wheels: [false, false, false, false],
    doors: [false, false],
    wear: 0,
    steam: 0,
  };
}

/** Adds one hit on a car of this size to its damage. */
export function hurt(
  damage: CarDamage,
  { x, z, kmh }: PartHit,
  { halfLength, halfWidth }: { readonly halfLength: number; readonly halfWidth: number },
): void {
  damage.wear += kmh;
  const end = z > 0 ? 0 : 1;
  const side = x > 0 ? 0 : 1;
  const corner = 2 * end + side;
  if (Math.abs(x) >= halfWidth - SIDE) {
    const along = z / halfLength;
    const within = ([from, to]: readonly [number, number], at: number) => at >= from && at <= to;
    if (kmh >= CAP_KMH) damage.caps[corner] = true;
    if (kmh >= WHEEL_KMH && within(AXLE, Math.abs(along))) damage.wheels[corner] = true;
    if (kmh >= DOOR_KMH && within(DOOR, along)) damage.doors[side] = true;
  }
  if (Math.abs(z) < halfLength - END) return;
  if (Math.abs(x) < MIDDLE) {
    if (kmh >= LAMPS_KMH) damage.lamps[2 * end] = damage.lamps[2 * end + 1] = true;
  } else if (kmh >= LAMP_KMH) damage.lamps[corner] = true;
  if (end === 0)
    damage.steam = Math.min(1, damage.steam + Math.max(0, kmh - STEAM_KMH) / STEAM_SPAN);
  if (kmh < HANG_KMH || damage.bumpers[end] === "lost") return;
  const off = kmh >= LOSE_KMH || damage.bumpers[end] === "hanging";
  damage.bumpers[end] = off ? "lost" : "hanging";
  // It comes off where it was hit and still holds at the other side.
  if (!off) damage.hinges[end] = side === 0 ? -1 : 1;
}

/** True while the car can still drive. */
export function drives({ wear, steam, wheels }: CarDamage): boolean {
  return wear <= DRIVES_WEAR && steam < DRIVES_STEAM && !wheels.includes(true);
}
