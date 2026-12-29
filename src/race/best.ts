// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-099: the best time of each track with each vehicle. It stays after a reload; without storage it
 * holds until the page closes.
 */

export const RACE_TIMES_KEY = "trudering-open-world.race-times";

type Times = ReadonlyMap<string, number>;

function readTimes(storage: () => Pick<Storage, "getItem">): Times {
  try {
    const stored: unknown = JSON.parse(storage().getItem(RACE_TIMES_KEY) ?? "{}");
    return new Map(
      Object.entries(stored as object).filter(
        (entry): entry is [string, number] =>
          typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] > 0,
      ),
    );
  } catch {
    // Blocked storage, or no JSON of an object.
    return new Map();
  }
}

/** The storage comes from a getter, because reading window.localStorage itself can throw. */
export function createBestTimes(storage: () => Pick<Storage, "getItem" | "setItem">) {
  let times = readTimes(storage);
  const name = (track: string, vehicle: string) => `${track}.${vehicle}`;
  const get = (track: string, vehicle: string) => times.get(name(track, vehicle));
  return {
    get,
    /** Keeps a time (s) when it is better, and returns the best one before it, if there was one. */
    add(track: string, vehicle: string, seconds: number): number | undefined {
      // Another window can have stored a time since then.
      times = new Map([...times, ...readTimes(storage)]);
      const before = get(track, vehicle);
      if (before !== undefined && before <= seconds) return before;
      times = new Map([...times, [name(track, vehicle), seconds]]);
      try {
        storage().setItem(RACE_TIMES_KEY, JSON.stringify(Object.fromEntries(times)));
      } catch {
        // Blocked or full storage: the time holds until the page closes.
      }
      return before;
    },
  };
}

export type BestTimes = ReturnType<typeof createBestTimes>;
