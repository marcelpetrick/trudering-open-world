// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-039: the sound of a thrown car. A hit is a low thump with crunching metal, a landing a
 * dull thud and broken glass a bright tinkle. REQ-059 adds cracking wood and rustling leaves,
 * REQ-061 the soft, comic thump of a baton and a whistle.
 * The parts are played by the sound graph (webAudio.ts) with its thump and noise burst voices.
 * The crash of the car the player's car hits and that car's own impact voice (car.ts) are one
 * hit: only the louder one plays.
 */
import { honkGain } from "./bridge";
import { impactLevel } from "./car";

export type CrashKind = "metal" | "ground" | "glass" | "wood" | "leaves" | "baton" | "whistle";

/** Contacts slower than this (m/s) make no sound. */
export const CRASH_QUIET = 2;
/** Contacts this fast (m/s, 100 km/h) or faster sound at full level. */
export const CRASH_LOUD = 100 / 3.6;

/** A sine thump whose pitch falls from hz to endHz; `at` is the delay in s. */
export interface CrashThump {
  readonly kind: "thump";
  readonly at: number;
  readonly hz: number;
  readonly endHz: number;
  readonly peak: number;
  readonly decay: number;
}

/** A filtered noise burst; `at` is the delay in s. */
export interface CrashBurst {
  readonly kind: "burst";
  readonly at: number;
  readonly type: "lowpass" | "bandpass" | "highpass";
  readonly hz: number;
  readonly q: number;
  readonly peak: number;
  readonly attack: number;
  readonly decay: number;
}

export type CrashPart = CrashThump | CrashBurst;

/** Level 0..1 of a contact at `speed` m/s, `distance` m from the player (as a honk). */
export function crashLevel(speed: number, distance: number): number {
  if (speed < CRASH_QUIET) return 0;
  return Math.min(1, speed / CRASH_LOUD) * honkGain(distance);
}

/** A voice of one hit: the player's car impact (car.ts) or the crash of the car it hit. */
export type HitVoice =
  | { readonly source: "impact"; readonly speed: number }
  | { readonly source: "crash"; readonly kind: CrashKind; readonly level: number };

/** Loudness 0..1 of a hit voice: the share of the impact voice, or the crash level. */
export function hitLevel(voice: HitVoice): number {
  return voice.source === "impact" ? impactLevel(voice.speed) : voice.level;
}

/** The voice that plays for one hit: the louder one; a tie goes to the player's car impact. */
export function louderHit(current: HitVoice | undefined, next: HitVoice): HitVoice {
  if (!current) return next;
  const before = hitLevel(current);
  const after = hitLevel(next);
  if (after !== before) return after > before ? next : current;
  return next.source === "impact" ? next : current;
}

type Recipe = readonly (readonly [string, ...number[]])[];

const RECIPES: Readonly<Record<CrashKind, Recipe>> = {
  metal: [
    ["thump", 0, 70, 40, 0.6, 0.25],
    ["lowpass", 0, 260, 0.8, 0.7, 0.003, 0.3],
    ["bandpass", 0.01, 1400, 1.6, 0.35, 0.002, 0.18],
    ["bandpass", 0.05, 2600, 3, 0.15, 0.002, 0.12],
    ["highpass", 0.03, 4200, 0.8, 0.08, 0.001, 0.25],
  ],
  ground: [
    ["thump", 0, 55, 35, 0.7, 0.3],
    ["lowpass", 0, 180, 0.7, 0.6, 0.004, 0.35],
    ["bandpass", 0.02, 900, 1.2, 0.2, 0.003, 0.15],
  ],
  glass: [
    ["highpass", 0, 3800, 0.9, 0.2, 0.001, 0.08],
    ["bandpass", 0.03, 5200, 4, 0.12, 0.001, 0.2],
    ["bandpass", 0.09, 6800, 5, 0.07, 0.001, 0.25],
  ],
  wood: [
    ["thump", 0, 150, 75, 0.45, 0.09],
    ["bandpass", 0, 950, 1.6, 0.5, 0.001, 0.07],
    ["bandpass", 0.04, 1700, 2.4, 0.35, 0.001, 0.05],
    ["bandpass", 0.09, 1200, 2, 0.25, 0.001, 0.08],
  ],
  leaves: [
    ["highpass", 0, 2600, 0.6, 0.22, 0.015, 0.3],
    ["bandpass", 0.04, 1900, 0.8, 0.18, 0.03, 0.4],
  ],
  baton: [
    ["thump", 0, 210, 90, 0.4, 0.11],
    ["lowpass", 0, 420, 0.8, 0.3, 0.004, 0.09],
  ],
  // Two tones close together beat against each other, as the pea in the whistle does.
  whistle: [
    ["thump", 0, 2350, 2300, 0.12, 0.3],
    ["thump", 0, 2385, 2330, 0.12, 0.3],
    ["bandpass", 0, 2350, 9, 0.12, 0.01, 0.28],
    ["thump", 0.36, 2350, 2250, 0.12, 0.45],
    ["thump", 0.36, 2385, 2280, 0.12, 0.45],
  ],
};

/** The parts of one crash sound at a level 0..1 (above 1 counts as 1); none when silent. */
export function crashSound(kind: CrashKind, level: number): CrashPart[] {
  if (!(level > 0)) return [];
  const scale = Math.min(1, level);
  return RECIPES[kind].map(([type, at = 0, hz = 0, a = 0, b = 0, c = 0, d = 0]) =>
    type === "thump"
      ? { kind: "thump", at, hz, endHz: a, peak: b * scale, decay: c }
      : {
          kind: "burst",
          at,
          type: type as CrashBurst["type"],
          hz,
          q: a,
          peak: b * scale,
          attack: c,
          decay: d,
        },
  );
}
