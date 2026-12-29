// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-086: the horn of each vehicle of the player, as numbers. Pure; ownHornSound.ts plays them, and
 * loads together with this file after the start. Which vehicle has which is in src/game/honk.ts.
 */
import { HORNS, PLAIN } from "./hornTones";

type NamedHorn = "hatchback" | "buggy" | "tank" | "bus" | "airplane" | "pogo" | "bicycle";
/** REQ-098: `street` and the place of its type in CAR_SHAPES is the horn of a taken car. */
export type HornId = NamedHorn | `street${number}`;
/** How often each has begun to sound. */
export type HornStarts = Readonly<Partial<Record<HornId, number>>>;

/** Two buzzing discs that sound as long as the key is held. */
export interface DiscHorn {
  readonly kind: "discs";
  readonly tones: readonly [number, number];
  /** Below this pitch (Hz) it is thin, above `dull` it is dull, and between them the steel rings. */
  readonly thin: number;
  readonly ring: { readonly hz: number; readonly q: number; readonly gain: number };
  readonly dull: number;
  readonly level: number;
  /** Seconds until it is loud and until it is silent again. */
  readonly attack: number;
  readonly release: number;
  /** The shortest and the longest time that it sounds (s). */
  readonly least: number;
  readonly most: number;
}

/** A note: when, how long (s), how loud, and its pitch (Hz) with the pitches that it glides to. */
export interface Note {
  readonly at: number;
  readonly seconds: number;
  readonly level: number;
  readonly hz: number;
  readonly glides: readonly (readonly [hz: number, seconds: number])[];
}

/** A little tune that always plays to its end. */
export interface TuneHorn {
  readonly kind: "tune";
  readonly wave: OscillatorType;
  /** The level of a sine one octave higher. */
  readonly octave: number;
  readonly band: { readonly type: BiquadFilterType; readonly hz: number; readonly q: number };
  readonly level: number;
  readonly attack: number;
  readonly release: number;
  readonly notes: readonly Note[];
}

/** The bell of rideSound.ts. */
export interface BellHorn {
  readonly kind: "bell";
}

export type OwnHorn = DiscHorn | TuneHorn | BellHorn;

const STEEL = { hz: 2600, q: 1.1, gain: 9 } as const;
const note = (at: number, seconds: number, hz: number): Note => ({
  ...{ at, seconds, hz },
  ...{ level: 1, glides: [] },
});

/** The low tones are 0.6 to 1.1 octaves apart, so that each is known at once. */
export const OWN_HORNS: Readonly<Record<NamedHorn, OwnHorn>> = {
  hatchback: {
    ...{ kind: "discs", tones: [415, 520], thin: 320, ring: STEEL, dull: 9000 },
    ...{ level: 0.155, attack: 0.014, release: 0.045, least: 0.18, most: 4 },
  },
  // Always the same short beep.
  buggy: {
    ...{ kind: "discs", tones: [640, 652], thin: 600, ring: STEEL, dull: 9000 },
    ...{ level: 0.16, attack: 0.008, release: 0.03, least: 0.16, most: 0.16 },
  },
  bus: {
    ...{ kind: "discs", tones: [220, 277], thin: 170, dull: 5000 },
    ring: { hz: 1500, q: 1, gain: 6 },
    ...{ level: 0.15, attack: 0.03, release: 0.08, least: 0.3, most: 4 },
  },
  // The horn of a ship. Most of it is above 300 Hz, so a telephone plays it too.
  tank: {
    ...{ kind: "discs", tones: [104, 131], thin: 85, dull: 2200 },
    ring: { hz: 700, q: 0.9, gain: 6 },
    ...{ level: 0.16, attack: 0.06, release: 0.15, least: 0.5, most: 5 },
  },
  // Toot-toot-tweet.
  airplane: {
    ...{ kind: "tune", wave: "triangle", octave: 0.25 },
    band: { type: "lowpass", hz: 9000, q: 0 },
    ...{ level: 0.42, attack: 0.008, release: 0.03 },
    notes: [note(0, 0.09, 784), note(0.11, 0.09, 988), note(0.22, 0.26, 1319)],
  },
  // A rubber ball: it squeaks when it is pressed, and breathes in again.
  pogo: {
    ...{ kind: "tune", wave: "sawtooth", octave: 0 },
    band: { type: "bandpass", hz: 1700, q: 1.5 },
    ...{ level: 0.75, attack: 0.005, release: 0.02 },
    notes: [
      {
        ...{ at: 0, seconds: 0.17, level: 1, hz: 820 },
        glides: [
          [1480, 0.05],
          [1050, 0.12],
        ],
      },
      { at: 0.2, seconds: 0.11, level: 0.45, hz: 760, glides: [[610, 0.11]] },
    ],
  },
  bicycle: { kind: "bell" },
};

const isNamed = (id: HornId): id is NamedHorn => Object.hasOwn(OWN_HORNS, id);

/** The horn of a vehicle. A car of the street has the tones that it has in the traffic. */
export function ownHornOf(id: HornId): OwnHorn {
  if (isNamed(id)) return OWN_HORNS[id];
  const { hz, thin } = HORNS[Number(id.slice("street".length))] ?? PLAIN;
  return { ...(OWN_HORNS.hatchback as DiscHorn), tones: hz, thin };
}
