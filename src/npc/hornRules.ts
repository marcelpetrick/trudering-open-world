// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-078: why, when and how a driver honks. Each reason is a rule of its own with a threshold (A-81);
 * horns.ts applies them to the traffic. Pure.
 */
import { boxContact, type Box } from "../cars/collision";
import { createRng, mixSeed } from "../rng";

/** The player blocks the lane, or stands at a green light; another traffic car sleeps at green. */
export type WaitReason = "blocked" | "green" | "sleeper";
/** The player touched the car, nearly hit it, comes on its lane, brakes hard before it, or cuts in. */
export type DangerReason = "touched" | "nearMiss" | "oncoming" | "braking" | "cutIn";
export type HornReason = WaitReason | DangerReason;
export type HornPattern = "tap" | "double" | "normal" | "long";
export type Temper = "patient" | "normal" | "impatient";

/** How a driver waits: seconds before the first honk, also at a green light, and between honks. */
export interface Manner {
  readonly wait: number;
  readonly green: number;
  readonly pause: number;
  /** One honk after the other; after the last one the driver shouts and gives up. */
  readonly ladder: readonly HornPattern[];
  readonly danger: Readonly<Record<DangerReason, HornPattern>>;
}

/** Even a patient driver honks at once after a hit or a near one. */
const FRIGHT = { touched: "normal", nearMiss: "normal", oncoming: "normal" } as const;
// Every first honk comes before a car drives round the player (BLOCKED_PASS_SECONDS in traffic.ts).
export const MANNERS: Readonly<Record<Temper, Manner>> = {
  patient: {
    ...{ wait: 2.8, green: 2.5, pause: 9, ladder: ["tap", "double", "normal"] },
    danger: { ...FRIGHT, braking: "tap", cutIn: "tap" },
  },
  normal: {
    ...{ wait: 2, green: 1.6, pause: 7, ladder: ["tap", "normal", "long"] },
    danger: { ...FRIGHT, oncoming: "long", braking: "normal", cutIn: "double" },
  },
  impatient: {
    ...{ wait: 1.2, green: 0.8, pause: 5, ladder: ["double", "normal", "long", "long"] },
    danger: {
      ...{ touched: "long", nearMiss: "long", oncoming: "long" },
      ...{ braking: "long", cutIn: "normal" },
    },
  },
};

/** A number from 0 to 1 for a driver, always the same one: honks draw no random numbers. */
export const share = (...values: number[]) => createRng(mixSeed(78, ...values)).next();

/** 35 % of the drivers are patient, 40 % normal and 25 % impatient. */
export function temperOf(seed: number, id: number): Temper {
  const at = share(seed, id);
  if (at < 0.35) return "patient";
  return at < 0.75 ? "normal" : "impatient";
}

const SECONDS = { tap: 0.12, double: 0.36, normal: 0.5 } as const;
/** How long (s) honk number `count` of a driver lasts; a long one 1.2 to 2.5 s. */
export function honkSeconds(pattern: HornPattern, seed: number, id: number, count: number): number {
  return pattern === "long" ? 1.2 + 1.3 * share(seed, id, count) : SECONDS[pattern];
}

/** Two flashes of the headlights go with a long honk: 1 while they are on, else 0. */
export function flashAt(pattern: HornPattern, since: number): number {
  return pattern === "long" && since < 0.6 && since % 0.36 < 0.2 ? 1 : 0;
}

/** Below this speed (m/s) a driver has time to react and does not honk at a danger ahead. */
export const DANGER_SPEED = 5;
/** The cosine of the way of the player against the lane: from here on along it, or towards the car. */
const ALONG = 0.35;
const TOWARDS = -0.7;

/** The player on the lane ahead, as a driver sees them. */
export interface Ahead {
  /** Speed of the car of this driver (m/s), and the bumper gap (m). */
  readonly speed: number;
  readonly gap: number;
  /** Speed of the player (m/s, never negative), and the cosine of their way against the lane. */
  readonly pace: number;
  readonly along: number;
}

/** The player was beside the lane and is on it now, closer than this many seconds. */
export const CUT_IN_SECONDS = 1;
export const cutsIn = ({ speed, gap, pace, along }: Ahead): boolean =>
  speed >= DANGER_SPEED && pace >= 1 && along >= ALONG && gap < CUT_IN_SECONDS * speed;

/** The player loses speed faster than this (m/s²), closer than this many seconds. */
export const HARD_BRAKING = 5;
export const BRAKING_SECONDS = 2;
export const brakesHard = ({ speed, gap, along }: Ahead, braking: number): boolean =>
  speed >= DANGER_SPEED &&
  along >= ALONG &&
  braking >= HARD_BRAKING &&
  gap < BRAKING_SECONDS * speed;

/** The player comes towards the car on its own half of the road, and they meet within this time. */
export const ONCOMING_SECONDS = 2.5;
const ONCOMING_PACE = 3;
/** `aside`: metres from the lane centre to the player; `half`: from there to the middle of the road. */
export const comesTowards = (
  { speed, gap, pace, along }: Ahead,
  aside: number,
  half: () => number,
): boolean =>
  pace >= ONCOMING_PACE &&
  along <= TOWARDS &&
  gap < ONCOMING_SECONDS * (speed + pace) &&
  aside < half();

/** A box and its velocity (m/s). */
export interface Moving extends Box {
  readonly vx: number;
  readonly vz: number;
}

/** A hit was this near (s), at this closing speed or more (m/s), and the player drove. */
export const NEAR_MISS_SECONDS = 0.4;
const NEAR_MISS_SPEED = 5;
const NEAR_MISS_PACE = 3;
const LOOKS = 8;

/** True when the player would hit the car within NEAR_MISS_SECONDS if nobody did anything. */
export function aimsAt(player: Moving, car: Moving): boolean {
  const [vx, vz] = [player.vx - car.vx, player.vz - car.vz];
  if (Math.hypot(vx, vz) < NEAR_MISS_SPEED) return false;
  if (Math.hypot(player.vx, player.vz) < NEAR_MISS_PACE) return false;
  for (let look = 1; look <= LOOKS; look++) {
    const t = (NEAR_MISS_SECONDS * look) / LOOKS;
    if (boxContact({ ...player, x: player.x + vx * t, z: player.z + vz * t }, car)) return true;
  }
  return false;
}
