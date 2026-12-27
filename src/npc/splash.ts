// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096, REQ-097: people who are hit by a balloon with water or paint. It is a joke: nobody is hurt,
 * nobody scolds. Water makes them stand and shake, paint makes them look at the mark on their clothes.
 * The mark goes after a minute. This file knows one mark, its times and its pose; who is hit, and who
 * may stand still now, the walkers (pedestrians.ts) and the simulation know. Pure, without random
 * numbers. REQ-096: the game calls it once the balloons fall.
 */
import type { Load } from "../throws/flight";
import { lanePose, nearestOnLane, type Lane } from "./graph";
import { SHOUTS, type Shout } from "./shout";
import { ROUNDING, isPolish } from "./street/startRules";

/** Water and paint stay on somebody for so long (s), and get smaller in the last seconds. */
export const MARK_SECONDS = 60;
const FADE_SECONDS = 5;
/** They shake off the water, or look at the paint, for so long (s). */
export const REACT_SECONDS: Readonly<Record<Load, number>> = { water: 2.4, paint: 3 };
/** At the start they step this far (m) away from the burst, in ASIDE_SECONDS. */
export const ASIDE = 0.5;
export const ASIDE_SECONDS = 0.25;
/** Nobody steps nearer than this (m) to the middle of a lane, or nearer than they are. */
export const LANE_ROOM = 1.8;
/** How much of the top a new mark covers. */
const COVER: Readonly<Record<Load, number>> = { water: 1, paint: 0.6 };

/** What somebody got, and what they still do about it. */
export interface Splash {
  readonly load: Load;
  /** The paint as sRGB hex. Water only makes the clothes darker. */
  readonly colour: number;
  /** Where the balloon burst. */
  readonly x: number;
  readonly z: number;
  /** Seconds left of the mark. */
  mark: number;
  /** Seconds left of the reaction, and whether it has begun. */
  react: number;
  begun: boolean;
}

/** A new hit takes the place of the old one: water washes the paint off. */
export function newSplash(load: Load, colour: number, x: number, z: number): Splash {
  const react = REACT_SECONDS[load];
  return { load, colour, x, z, mark: MARK_SECONDS, react, begun: false };
}

/** One step of the mark. False when it is gone. */
export function keepsMark(splash: Splash, dt: number): boolean {
  splash.mark -= dt;
  return splash.mark > ROUNDING;
}

/**
 * One step of the reaction. Who cannot stand still now reacts `later`; who has something better to do
 * does `never`, and only has the mark. True while they react.
 */
export function reacts(splash: Splash, dt: number, when: "now" | "later" | "never"): boolean {
  if (when === "now") {
    splash.begun = true;
    splash.react -= dt;
    if (splash.react <= ROUNDING) splash.react = 0;
  } else if (when === "never" || splash.begun) splash.react = 0;
  return isReacting(splash);
}

export const isReacting = (splash: Splash | undefined): boolean =>
  splash !== undefined && splash.begun && splash.react > ROUNDING;

/** How much of the top the mark covers now, 0 to 1. */
export const coverOf = ({ load, mark }: Splash): number =>
  COVER[load] * Math.min(1, Math.max(0, mark / FADE_SECONDS));

/** The turn of the body, the raise of the right arm and the fold of its elbow (rad). */
export interface SplashPose {
  readonly turn: number;
  readonly arm: number;
  readonly fold: number;
}
/** They shake to both sides this far (rad), so often in a second, with an arm away from the body. */
const SHAKE = { turn: 0.35, often: 5, arm: 1, swing: 0.25 } as const;
/** The hand is at the chest (handAt in look.ts). */
const CHEST = { arm: -0.35, fold: 2.35 } as const;
/** The arm takes this long (s) to get there, and back. */
const SOFT = 0.35;

/** How somebody looks while they react; undefined when they do not. */
export function splashPose(splash: Splash | undefined): SplashPose | undefined {
  if (!splash || !isReacting(splash)) return undefined;
  const { load, react } = splash;
  const done = REACT_SECONDS[load] - react;
  const share = Math.min(1, done / SOFT, react / SOFT);
  if (load === "paint") return { turn: 0, arm: share * CHEST.arm, fold: share * CHEST.fold };
  const swing = Math.sin(2 * Math.PI * SHAKE.often * done);
  return {
    turn: share * SHAKE.turn * swing,
    arm: share * (SHAKE.arm + SHAKE.swing * swing),
    fold: 0,
  };
}

/**
 * What they say: startled, but never a scolding. The words are those of short shouts, so each has its
 * bubble and its subtitle. The code asks for a line by its ID.
 */
const WORDS = {
  "splash.whoops": "Hoppla!",
  "splash.sheesh": "Sheesh!",
  "splash.bruh": "Bruh!",
  "splash.dude": "Digga, was?!",
  "splash.crazy": "Das crazy, Bro!",
  "splash.ojej": "Ojej!",
  "splash.ej": "Ej!",
  "splash.halo": "No halo?!",
} as const satisfies Readonly<Record<string, Shout>>;
export type SplashLineId = keyof typeof WORDS;
export const splashWords = (id: SplashLineId): Shout => WORDS[id];
/** The place of its words in SHOUTS: the row of the speech bubble. */
export const splashRow = (id: SplashLineId): number => SHOUTS.indexOf(WORDS[id]);

type Lines = readonly [SplashLineId, SplashLineId, ...SplashLineId[]];
const LINES: Readonly<Record<Load, { readonly german: Lines; readonly polish: Lines }>> = {
  water: {
    german: ["splash.whoops", "splash.sheesh", "splash.bruh"],
    polish: ["splash.ojej", "splash.ej"],
  },
  paint: {
    german: ["splash.dude", "splash.crazy", "splash.sheesh"],
    polish: ["splash.ojej", "splash.halo"],
  },
};

/** The line of person `id` when they speak for the `count`-th time: another one the next time. */
export function splashLine(load: Load, id: number, count: number): SplashLineId {
  const lines = LINES[load][isPolish(id) ? "polish" : "german"];
  return lines[(id + count) % lines.length] as SplashLineId;
}

/** Tells how far (m) a place is from the middle of the nearest lane, or LANE_ROOM when it is farther. */
export function createLaneRoom(lanes: readonly Lane[]): (x: number, z: number) => number {
  const boxes = lanes.map((lane) => ({
    lane,
    ...{ left: Math.min(...lane.xs), right: Math.max(...lane.xs) },
    ...{ top: Math.min(...lane.zs), bottom: Math.max(...lane.zs) },
  }));
  return (x, z) => {
    let room = LANE_ROOM;
    for (const { lane, left, right, top, bottom } of boxes) {
      if (x < left - room || x > right + room || z < top - room || z > bottom + room) continue;
      const place = lanePose(lane, nearestOnLane(lane, x, z).s);
      room = Math.min(room, Math.hypot(place.x - x, place.z - z));
    }
    return room;
  };
}
