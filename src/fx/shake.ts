// SPDX-License-Identifier: GPL-3.0-or-later
/** Camera shake after the explosion, and after a strong crash (REQ-039): a fast wobble that fades out. */

export const SHAKE_SECONDS = 1.2;
/** Largest offset per axis (m) at strength 1. */
const AMPLITUDE = 0.4;

/** REQ-104: from this distance (m) on, nobody else feels the blast of a player. */
export const BLAST_REACH = 40;

/** The strength of a blast so far (m) from somebody whom it does not hit: 1 beside it, then less. */
export const blastShare = (away: number): number => Math.max(0, 1 - away / BLAST_REACH);

/**
 * REQ-104: whom the shake of a vehicle is for while nobody sits in it. The vehicle of each player has a
 * name of its own here and no view has it, so a blast counts by distance for all and a bump for nobody.
 */
export const emptyOf = ({ id }: { readonly id: number }) => ({ id: -1 - id });

/** Offset to add to the camera position, age seconds after the blast. */
export function cameraShake(age: number, strength: number): { x: number; y: number; z: number } {
  if (age < 0 || age >= SHAKE_SECONDS) return { x: 0, y: 0, z: 0 };
  const size = AMPLITUDE * strength * (1 - age / SHAKE_SECONDS) ** 2;
  return {
    x: size * Math.sin(age * 47),
    y: size * Math.sin(age * 61 + 1),
    z: size * Math.sin(age * 53 + 2),
  };
}

/** REQ-039: a crash shake lasts this long (s). */
export const CRASH_SHAKE_SECONDS = 0.35;
/** Largest offset per axis (m) of a crash shake at strength 1. */
const CRASH_AMPLITUDE = 0.12;
/** Hits slower than this (km/h) do not shake the camera. */
export const SHAKE_KMH = 30;
/** Hits this fast (km/h) or faster shake at full strength. */
const FULL_SHAKE_KMH = 100;
/** Strength of the weakest shake, at SHAKE_KMH. */
const WEAKEST = 0.3;

/** REQ-039: the camera offset of a crash shake, age seconds after the hit: short and small. */
export function crashShake(age: number, strength: number): { x: number; y: number; z: number } {
  if (age < 0 || age >= CRASH_SHAKE_SECONDS) return { x: 0, y: 0, z: 0 };
  const size = CRASH_AMPLITUDE * strength * (1 - age / CRASH_SHAKE_SECONDS) ** 2;
  return {
    x: size * Math.sin(age * 83),
    y: size * Math.sin(age * 97 + 1),
    z: size * Math.sin(age * 89 + 2),
  };
}

/** REQ-039: shake strength 0..1 of a hit at `speed` m/s. */
export function crashStrength(speed: number): number {
  const kmh = speed * 3.6;
  if (kmh < SHAKE_KMH - 1e-9) return 0;
  return WEAKEST + (1 - WEAKEST) * Math.min(1, (kmh - SHAKE_KMH) / (FULL_SHAKE_KMH - SHAKE_KMH));
}
