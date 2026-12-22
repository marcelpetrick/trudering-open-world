// SPDX-License-Identifier: GPL-3.0-or-later
// Points of the missions and the local high score list (REQ-050, docs/tech.md B40). Pure: the
// browser storage is passed in.
import { ERRAND_IDS, type ErrandId } from "./errands";

/** Time to look at the map, turn round and stop, in seconds. */
const BASE_SECONDS = 15;
/** Seconds per metre at 3 m/s on foot: a run is 4 m/s, a walk 1.4 m/s. */
const FOOT_PACE = 1 / 3;
/** Seconds per metre at 36 km/h in the car. */
const CAR_PACE = 1 / 10;

export const MAX_POINTS = 1000;
/** Full points up to this share of the target time, none from the second share on. */
const FULL_AT = 0.75;
const NOTHING_AT = 2.5;

/**
 * The fair time for a way over the streets. Each metre driven replaces one metre on foot, up to
 * the whole way. So a detour never makes the target longer.
 */
export function targetSeconds(streetMetres: number, carMetres: number): number {
  const driven = Math.min(carMetres, streetMetres);
  return BASE_SECONDS + driven * CAR_PACE + (streetMetres - driven) * FOOT_PACE;
}

/** 1000 points for a fast errand, 857 on the target time, 0 from 2.5 times that time on. */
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
}

export const HIGH_SCORE_KEY = "trudering-open-world.mission-scores";
const LIST_LENGTH = 10;

function isHighScore(item: unknown): item is HighScore {
  if (typeof item !== "object" || item === null) return false;
  const { errand, place, points, seconds } = item as Record<string, unknown>;
  return (
    ERRAND_IDS.some((id) => id === errand) &&
    typeof place === "string" &&
    Number.isInteger(points) &&
    (points as number) >= 0 &&
    (points as number) <= MAX_POINTS &&
    typeof seconds === "number" &&
    seconds > 0
  );
}

/** The best ten: more points first, then the shorter time. Equal entries keep their order. */
function best(scores: readonly HighScore[]): HighScore[] {
  return scores
    .toSorted((a, b) => b.points - a.points || a.seconds - b.seconds)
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
  /** Adds a result, stores the list and returns its rank from 1 on; undefined below the ten. */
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
