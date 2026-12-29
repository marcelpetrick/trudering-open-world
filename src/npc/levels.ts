// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-091: the steps in which the crowd and the traffic grow while the computer has time for them. The
 * first level holds the numbers that the game starts with, and it never has fewer. governor.ts chooses
 * the level. Pure.
 */
import type { QualitySetting } from "../look/quality";

/** The most people and cars around the player; quiet streets hold fewer people (crowdSize). */
export interface CrowdLevel {
  readonly people: number;
  readonly cars: number;
}
export type Levels = readonly [CrowdLevel, ...CrowdLevel[]];

/** Measured in docs/perf.md. */
export const LEVELS: Readonly<Record<QualitySetting, Levels>> = {
  low: [
    { people: 125, cars: 16 },
    { people: 190, cars: 20 },
    { people: 250, cars: 24 },
  ],
  high: [
    { people: 500, cars: 40 },
    { people: 625, cars: 50 },
    { people: 750, cars: 60 },
  ],
};

/** What a window of time has shown; the crowd goes by it. */
export interface CrowdReading {
  /** Work of the processor and of the card for 1/60 s (ms); undefined where nobody can read it. */
  readonly busy: number;
  readonly card: number | undefined;
  /** The share of the pictures that came late or not at all. */
  readonly late: number;
  /** The median time between two pictures (ms), whoever is the reason for it. */
  readonly median: number;
}
/** REQ-073: the size of the picture goes by one more number. */
export interface Reading extends CrowdReading {
  /** The time for each picture that was really drawn (ms). */
  readonly pace: number;
}
/** What a test makes up. Without a median the pictures keep the budget; the pace is the median. */
export type MadeUpReading = Omit<CrowdReading, "median"> & Partial<Pick<CrowdReading, "median">>;

export interface LevelChange {
  /** Seconds on the clock of the governor. */
  readonly at: number;
  readonly from: number;
  readonly to: number;
  readonly reason: "spare" | "load";
}

/** For the tests. */
export interface CrowdState {
  /** From 0, the start, to `levels` - 1. */
  readonly level: number;
  readonly levels: number;
  /** The most people and cars of this level. */
  readonly most: CrowdLevel;
  /** People and cars above the numbers of the start may come. */
  readonly grows: boolean;
  /** Why the level changed last. */
  readonly reason: "start" | LevelChange["reason"];
  /** What the last window has shown. */
  readonly reading: Reading | undefined;
  readonly changes: readonly LevelChange[];
  /**
   * Only in a browser that a test drives: from now on each window shows these times, and the steps of
   * the game are its clock.
   */
  readonly pretend?: ((reading: MadeUpReading) => void) | undefined;
}
