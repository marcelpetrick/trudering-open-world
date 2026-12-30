// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: how the calls of the crows sound at the ear of the player: which cut of the recording,
 * how high, how loud and from which side. Pure; crows.ts plays it.
 */
import { earFor } from "./ears";
import { createRandom, type Random } from "./random";

/** Start and length (s) of each call in crow-calls.wav, as tools/cut_crow_calls.py prints them. */
export const CALL_PLACES: readonly (readonly [start: number, seconds: number])[] = [
  [0.03, 0.46],
  [0.52, 0.504],
  [1.054, 0.538],
  [1.622, 0.522],
  [2.174, 0.53],
  // Two short notes, one after the other.
  [2.734, 0.425],
  [3.189, 0.366],
];

export type CallKind = "call" | "alarm" | "happy" | "beg";

/** One call at the ear. */
export interface CrowVoice {
  readonly kind: CallKind;
  /** Index in CALL_PLACES. */
  readonly place: number;
  /** Speed of the recording: above 1 it is quicker and higher. */
  readonly rate: number;
  /** Level 0..1, and the side from -1 (left) to 1 (right). */
  readonly gain: number;
  readonly pan: number;
}

/** What the player hears of the crows now. */
export interface CrowSound {
  readonly calls: readonly CrowVoice[];
  /** Level 0..1 of the flock in the background. */
  readonly level: number;
}

/** The calls of a kind, how quick they are and how loud. */
const KINDS: Readonly<
  Record<CallKind, { places: readonly number[]; rate: readonly [number, number]; gain: number }>
> = {
  call: { places: [0, 1, 2, 3, 4], rate: [0.92, 1.06], gain: 0.8 },
  alarm: { places: [0, 3, 4], rate: [1.05, 1.15], gain: 1 },
  // The owner's happy noises: quicker and a bit higher (REQ-070).
  happy: { places: [1, 2, 5, 6, 5, 6], rate: [1.18, 1.36], gain: 0.75 },
  beg: { places: [5, 6], rate: [1, 1.12], gain: 0.5 },
};
/** Full level up to this distance, silence from the second one on (m). */
const CALL_NEAR = 5;
const CALL_FAR = 160;
/** The background: full up to so far from the pitches, silent from so far on (m). */
const FLOCK_NEAR = 15;
const FLOCK_FAR = 200;
/** A crow nearer than this (m) is heard from both sides. */
const BESIDE = 3;

export interface Ear {
  readonly x: number;
  readonly z: number;
  /** Metres above the ground. */
  readonly height: number;
  /** Unit vector to the right of the picture. */
  readonly rightX: number;
  readonly rightZ: number;
}

export interface HeardCall {
  readonly kind: CallKind;
  readonly x: number;
  readonly z: number;
}

/** Level 0..1 that falls with the distance and reaches 0 without a step. */
function fall(distance: number, near: number, far: number): number {
  if (!(distance < far)) return 0;
  const rest = near / far;
  return (near / Math.max(distance, near) - rest) / (1 - rest);
}

/**
 * The calls with a level above 0, and the background at `distance` metres from the pitches. Of two
 * players the nearer one hears each call (REQ-104).
 */
export function createCrowHearing(random: Random = createRandom(5)) {
  function voice({ kind, x, z }: HeardCall, ear: Ear): CrowVoice[] {
    const [dx, dz] = [x - ear.x, z - ear.z];
    const distance = Math.hypot(dx, dz, ear.height);
    const { places, rate, gain } = KINDS[kind];
    const heard = gain * fall(distance, CALL_NEAR, CALL_FAR);
    if (heard === 0) return [];
    const place = places[Math.floor(random() * places.length)] as number;
    const [low, high] = rate;
    const side = (dx * ear.rightX + dz * ear.rightZ) / Math.max(distance, BESIDE);
    return [{ kind, place, rate: low + (high - low) * random(), gain: heard, pan: 0.85 * side }];
  }
  return (
    calls: readonly HeardCall[],
    distance: number | undefined,
    ears: Ear | readonly Ear[],
  ): CrowSound | undefined => {
    if (distance === undefined) return undefined;
    const height = Math.min(...[ears].flat().map((ear) => ear.height));
    const level = fall(Math.hypot(distance, height), FLOCK_NEAR, FLOCK_FAR);
    return { calls: calls.flatMap((call) => voice(call, earFor(ears, call))), level };
  };
}
