// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the best times of the city race, the fastest first. They stay after a reload; without storage
 * they hold until the page closes.
 */
import { cleanName } from "./name";

export const CITY_TIMES_KEY = "trudering-open-world.city-race-times";
const VERSION = 1;
/** So many times stay for each course (A-414). */
const KEPT = 10;

export interface BestTime {
  /** The `id` of the course. */
  readonly course: string;
  /** Empty when the racer typed none. */
  readonly name: string;
  /** For all laps. */
  readonly seconds: number;
}

/** Another list, for example of a newer version of the game, is `foreign` and stays as it is. */
interface Stored {
  readonly times: readonly BestTime[];
  readonly foreign: boolean;
}

const isTime = (seconds: unknown): seconds is number =>
  Number.isFinite(seconds) && (seconds as number) > 0;

function timeOf(item: unknown): BestTime[] {
  const { course, name, seconds } = Object(item) as Record<string, unknown>;
  if (typeof course !== "string" || typeof name !== "string") return [];
  if (!isTime(seconds)) return [];
  return [{ course, name: cleanName(name), seconds }];
}

function read(storage: () => Pick<Storage, "getItem">): Stored {
  try {
    const stored: unknown = JSON.parse(storage().getItem(CITY_TIMES_KEY) ?? "null");
    const { version, times } = Object(stored) as Record<string, unknown>;
    return {
      times: version === VERSION && Array.isArray(times) ? times.flatMap(timeOf) : [],
      foreign: typeof version === "number" && version > VERSION,
    };
  } catch {
    // Blocked storage or broken JSON.
    return { times: [], foreign: false };
  }
}

/** The fastest ten of each course. Equal times keep their order, so the older one stays. */
function best(times: readonly BestTime[]): readonly BestTime[] {
  const counts = new Map<string, number>();
  return times
    .toSorted((a, b) => a.seconds - b.seconds)
    .filter(({ course }) => {
      const count = (counts.get(course) ?? 0) + 1;
      counts.set(course, count);
      return count <= KEPT;
    });
}

/** The storage comes from a getter, because reading window.localStorage itself can throw. */
export function createCityTimes(storage: () => Pick<Storage, "getItem" | "setItem">) {
  /** What the storage did not take. */
  let unsaved: readonly BestTime[] = [];
  // Another window can have stored a time since the last look.
  const now = () => {
    const { times, foreign } = read(storage);
    return { times: best([...times, ...unsaved]), foreign };
  };

  function save() {
    const { times, foreign } = now();
    if (foreign) return;
    try {
      storage().setItem(CITY_TIMES_KEY, JSON.stringify({ version: VERSION, times }));
      unsaved = [];
    } catch {
      // Blocked or full storage: the times hold until the page closes.
    }
  }

  /** The times of a course, the fastest first. Equal ones share a place (A-415). */
  const list = (course: string) =>
    now()
      .times.filter((time) => time.course === course)
      .map((time, _index, all) => ({
        ...time,
        place: 1 + all.filter(({ seconds }) => seconds < time.seconds).length,
      }));

  return {
    list,
    /** False while a time holds only until the page closes. */
    get stored(): boolean {
      return unsaved.length === 0;
    },
    /** Keeps the time of a finisher and returns its place, or undefined when ten are at least as fast. */
    add({ course, name, seconds }: BestTime): number | undefined {
      if (!isTime(seconds)) return undefined;
      const time = { course, name: cleanName(name), seconds };
      unsaved = [...unsaved, time];
      const kept = now().times.includes(time);
      save();
      return kept ? 1 + list(course).filter((one) => one.seconds < seconds).length : undefined;
    },
  };
}

export type CityTimes = ReturnType<typeof createCityTimes>;
