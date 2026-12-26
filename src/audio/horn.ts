// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-078: how the horn of each type of car sounds, and how the player hears it: from the side of the
 * car, quieter and duller with the distance, and a little higher while the car comes nearer. Pure;
 * hornSound.ts plays it, and loads together with this file when the audio starts.
 */
import { share, type HornPattern } from "../npc/hornRules";
import { honkGain } from "./bridge";
import type { Ear } from "./crowCalls";

/** The two discs of a horn (Hz), and the corner below which they are thin (Hz). */
export interface HornTone {
  readonly hz: readonly [number, number];
  readonly thin: number;
}

/** The horn of a hatchback, and of a type without one of its own. */
const PLAIN: HornTone = { hz: [435, 535], thin: 420 };
/** By the index of CAR_SHAPES: a small car is high and thin, a van low and full. */
const HORNS: readonly HornTone[] = [
  PLAIN,
  { hz: [400, 500], thin: 320 }, // saloon
  { hz: [390, 485], thin: 320 }, // estate
  { hz: [330, 415], thin: 180 }, // van
  { hz: [505, 610], thin: 600 }, // small car
  { hz: [350, 440], thin: 200 }, // SUV
  { hz: [300, 375], thin: 150 }, // delivery van
  { hz: [410, 510], thin: 320 }, // taxi
];

/** The pitch of each disc is up to this much (cents) off, always the same for a car. */
const OFF = 25;
const cents = (value: number) => 2 ** (value / 1200);

/** The horn of a car of this type; no two cars sound quite the same. */
export function hornOf(variant: number, id: number): HornTone {
  const { hz, thin } = HORNS[variant] ?? PLAIN;
  const off = (disc: number) => cents(OFF * (2 * share(id, disc) - 1));
  return { hz: [hz[0] * off(1), hz[1] * off(2)], thin };
}

/** When the horn is pressed: start and length (s) of each stroke. */
export function strokesOf(pattern: HornPattern, seconds: number): readonly [number, number][] {
  if (pattern !== "double") return [[0, seconds]];
  const third = seconds / 3;
  return [
    [0, third],
    [2 * third, third],
  ];
}

/** The place and the velocity (m/s) of a car that honks. */
export interface HornPlace {
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
}
/** The player's ear with its own velocity (m/s). */
export type HornEar = Ear & Pick<HornPlace, "vx" | "vz">;

/** A horn as the player hears it now. */
export interface HeardHorn {
  /** Level 0..1, and the side from -1 (left) to 1 (right). */
  readonly gain: number;
  readonly pan: number;
  /** The air takes everything above it away (Hz). */
  readonly cutoff: number;
  /** The shift of the pitch while the car passes. */
  readonly cents: number;
}

/** Closer than this (m) a horn is heard from both sides. */
const BESIDE = 3;
const WIDEST = 0.85;
/** The air: this bright (Hz) next to the car, and duller by 1/e each so many metres. */
const BRIGHT = 9000;
const DULL = 90;
const DULLEST = 700;
const SOUND_SPEED = 343;
/** Faster than this (m/s) nothing passes; a car that was put elsewhere makes no squeak. */
const FASTEST = 60;

/**
 * Honks may be quieter at night: a factor for the hour of the day, 0 to 24. The game has no night yet,
 * so it is 1 at every hour.
 */
export const nightLevel: (hour: number) => number = () => 1;
const NOON = 12;

/** How the player hears the horn of a car at this place. */
export function hearHorn(car: HornPlace, ear: HornEar): HeardHorn {
  const [dx, dz] = [car.x - ear.x, car.z - ear.z];
  const distance = Math.hypot(dx, dz, ear.height);
  const away = ((car.vx - ear.vx) * dx + (car.vz - ear.vz) * dz) / Math.max(distance, BESIDE);
  const speed = Math.min(FASTEST, Math.max(-FASTEST, away));
  return {
    gain: honkGain(distance) * nightLevel(NOON),
    pan: (WIDEST * (dx * ear.rightX + dz * ear.rightZ)) / Math.max(distance, BESIDE),
    cutoff: Math.max(DULLEST, BRIGHT * Math.exp(-distance / DULL)),
    cents: -1200 * Math.log2(1 + speed / SOUND_SPEED),
  };
}

/** What a car that honks tells the sound (HonkEvent in src/npc/simulation.ts). */
export interface HonkingCar extends Pick<HornPlace, "x" | "z"> {
  readonly id: number;
  readonly variant: number;
  readonly pattern: HornPattern;
  readonly seconds: number;
}
