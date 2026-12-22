// SPDX-License-Identifier: GPL-3.0-or-later
// Points of the missions and the local high score list (REQ-050, docs/tech.md B40). Pure: the
// browser storage is passed in.
import { ERRAND_IDS, type ErrandId } from "./errands";

/** Seconds per metre at 3 m/s on foot: a run is 4 m/s, a walk 1.4 m/s. */
const FOOT_PACE = 1 / 3;
/** Seconds per metre on the pogo stick: its fast hop of 5.6 m/s scores as much as a run. */
const POGO_PACE = 1 / 4.2;
/** The car gets this many times the time at the speed limits: the slack that a run has on foot. */
const CAR_SLACK = 4 / 3;
/** Seconds to get in and to turn the car, and to brake and stop at each checkpoint. */
const GET_IN_SECONDS = 10;
const STOP_SECONDS = 12;

export const MAX_POINTS = 1000;
/** Full points up to this share of the target time, none from the second share on. */
const FULL_AT = 0.6;
const NOTHING_AT = 2.5;

/** The metres that the player moved during an errand. */
export interface Moved {
  readonly footMetres: number;
  readonly pogoMetres: number;
  readonly carMetres: number;
}

/** The part of an errand that sets its target time. */
interface Way {
  readonly streetMetres: number;
  /** The seconds for the street metres at the speed limits. */
  readonly limitSeconds: number;
  readonly checkpoints: readonly unknown[];
}

/**
 * The fair time for the metres moved, together at most the way over the streets. So neither a
 * shorter way nor a detour makes the target easier. The time of the whole drive, with the time to
 * get in and to stop, counts by the share of the way in the car.
 */
export function targetSeconds(way: Way, moved: Moved): number {
  const { streetMetres, limitSeconds, checkpoints } = way;
  const driven = Math.min(moved.carMetres, streetMetres);
  const hopped = Math.min(moved.pogoMetres, streetMetres - driven);
  const walked = Math.min(moved.footMetres, streetMetres - driven - hopped);
  const drive = CAR_SLACK * limitSeconds + GET_IN_SECONDS + STOP_SECONDS * checkpoints.length;
  return (drive * driven) / streetMetres + hopped * POGO_PACE + walked * FOOT_PACE;
}

/**
 * 921 points for a steady run or fast hops on the pogo stick, 1000 from 0.6 times the target time
 * on, 0 from 2.5 times on.
 */
export function pointsFor(seconds: number, target: number): number {
  const share = (NOTHING_AT - seconds / target) / (NOTHING_AT - FULL_AT);
  return Math.round(MAX_POINTS * Math.min(Math.max(share, 0), 1));
}

export interface HighScore {
  readonly errand: ErrandId;
  /** The name of the shop or school. */
  readonly place: string;
  readonly points: number;
  readonly seconds: number;
  readonly targetSeconds: number;
}

export const HIGH_SCORE_KEY = "trudering-open-world.mission-scores";
const LIST_LENGTH = 10;

function isHighScore(item: unknown): item is HighScore {
  if (typeof item !== "object" || item === null) return false;
  const { errand, place, points, seconds, targetSeconds } = item as Record<string, unknown>;
  return (
    ERRAND_IDS.some((id) => id === errand) &&
    typeof place === "string" &&
    Number.isInteger(points) &&
    (points as number) >= 0 &&
    (points as number) <= MAX_POINTS &&
    typeof seconds === "number" &&
    seconds > 0 &&
    typeof targetSeconds === "number" &&
    targetSeconds > 0
  );
}

/**
 * The best ten: more points first, then the better time against the target. So a near shop has no
 * advantage. Equal entries keep their order.
 */
function best(scores: readonly HighScore[]): HighScore[] {
  const share = ({ seconds, targetSeconds }: HighScore) => seconds / targetSeconds;
  return scores
    .toSorted((a, b) => b.points - a.points || share(a) - share(b))
    .slice(0, LIST_LENGTH);
}

function readScores(storage: () => Pick<Storage, "getItem">): HighScore[] {
  try {
    const stored: unknown = JSON.parse(storage().getItem(HIGH_SCORE_KEY) ?? "[]");
    return Array.isArray(stored) ? best(stored.filter(isHighScore)) : [];
  } catch {
    // Blocked storage or broken JSON.
    return [];
  }
}

export interface HighScores {
  /** At most ten entries, the best first. */
  readonly list: readonly HighScore[];
  /** Adds a result, stores the list and returns its rank from 1 on; undefined below the ten or without a target time. */
  add(score: HighScore): number | undefined;
}

/** The storage comes from a getter, because reading window.localStorage itself can throw. */
export function createHighScores(storage: () => Pick<Storage, "getItem" | "setItem">): HighScores {
  let list = readScores(storage);
  return {
    get list() {
      return list;
    },
    add(score) {
      // Only jumps or a flight: there is no target time, so there is nothing to compare.
      if (!isHighScore(score)) return undefined;
      list = best([...list, score]);
      const rank = list.indexOf(score) + 1;
      if (rank === 0) return undefined;
      try {
        storage().setItem(HIGH_SCORE_KEY, JSON.stringify(list));
      } catch {
        // Blocked or full storage: the list holds until the page closes.
      }
      return rank;
    },
  };
}
