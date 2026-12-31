// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: what the picture of the city race gets from outside, as plain values. The rules
 * (src/modes/cityRace) and the keys (src/input) know nothing of this folder, and it knows nothing of
 * them: the one who joins them hands over these values and the callbacks.
 */

/** The racers in the order of the halves: red above, blue below. */
export const SIDES = ["red", "blue"] as const;
export type Side = (typeof SIDES)[number];
/** One value for each racer. */
export type Both<T> = Readonly<Record<Side, T>>;

/** A gate of the course: its middle, and the way through it (0 is +z). */
export interface ArchPlace {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  /** The clear way between the posts (m). */
  readonly width: number;
  /** The carriageway from kerb to kerb (m), for a line on it; without it the line has the clear way. */
  readonly road?: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** What the keys of a racer do. The pause belongs to both. */
export const RACE_KEYS = [
  ...(["forward", "back", "left", "right", "boost", "handbrake"] as const),
  ...(["fire", "enter", "garage", "giveUp"] as const),
] as const;
export type RaceKey = (typeof RACE_KEYS)[number];
/** What stands on the key of an action now, for example "⌫". */
export type KeyName = (action: RaceKey | "pause") => string;

/** What a racer can do now with a key of their own. */
export type PromptId = "enter" | "leave" | "garage";

/** How a racer is doing, as the rules say it. */
export interface RacerView {
  readonly status: "racing" | "finished" | "gaveUp";
  /** Full laps. */
  readonly laps: number;
  /** The gate that counts next: 0 is the start and finish line, then come the checkpoints. */
  readonly next: number | undefined;
  /** The time of a finisher (s). */
  readonly seconds: number | undefined;
  /** How long the key to give up is held, as a share from 0 to 1. */
  readonly givingUp: number;
}

/** What one half shows. */
export interface HudState {
  readonly racer: RacerView;
  /** The big word in the middle: a number of the countdown, START for a moment, or the pause. */
  readonly big?: number | "start" | "paused" | undefined;
  /** The laps and the checkpoints of the course. */
  readonly laps: number;
  readonly checkpoints: number;
  /** This racer has crossed the start line for the first time: from then on it is the finish line. */
  readonly begun: boolean;
  /** The shared clock (s). */
  readonly seconds: number;
  /** This racer is done, and the other one still races. */
  readonly waiting: boolean;
  readonly prompts: readonly PromptId[];
  /** The vehicle that this racer sits in. */
  readonly vehicle?: VehicleView | undefined;
}

export interface VehicleView {
  /** In km/h. */
  readonly speed: number;
  /** From 0 to 100 percent. */
  readonly health: number;
  /** The charge of the boost, from 0 to 1; undefined for a vehicle without one. */
  readonly boost?: { readonly share: number; readonly state: string } | undefined;
  /** How far the gun has loaded, from 0 to 1; undefined for a vehicle without one. */
  readonly reload?: { readonly share: number } | undefined;
}

/** One line of the end: the number of the racer (0 is red), and no place and time for who gave up. */
export interface RaceLine {
  readonly racer: number;
  readonly place: number | undefined;
  readonly seconds: number | undefined;
}

/** A row of the list of best times, the fastest first. Equal times share a place. */
export interface TimeRow {
  readonly place: number;
  /** Empty when nobody typed one. */
  readonly name: string;
  readonly seconds: number;
}

/** Writes a time (s), for example 4:21.3. */
export type Clock = (seconds: number) => string;
