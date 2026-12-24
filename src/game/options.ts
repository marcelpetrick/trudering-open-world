// SPDX-License-Identifier: GPL-3.0-or-later
// The player's choices of the options menu (REQ-052, A-49). Pure: the browser storage is passed
// in. The game code reads `current` at the moment it needs a choice, so a change counts at once.

export interface GameOptions {
  /** Crashes, scrapes and hard drifts damage the player's car. */
  readonly carDamage: boolean;
  /** Police may chase the player (REQ-051); without it no chase may start. */
  readonly policeChases: boolean;
  /** Officers get out after a catch (REQ-061); without it the catch only holds the player. */
  readonly arrestScene: boolean;
  /** The minimap turns, so that the way ahead is up (REQ-062). */
  readonly mapTurns: boolean;
  /** The speedometer shows while driving and flying (REQ-064). */
  readonly speedometer: boolean;
}

export const DEFAULT_OPTIONS: GameOptions = {
  carDamage: true,
  policeChases: true,
  arrestScene: true,
  mapTurns: true,
  speedometer: true,
};

/** The key of each choice in localStorage: "1" on, "0" off. */
export const OPTION_STORAGE_KEYS: Readonly<Record<keyof GameOptions, string>> = {
  carDamage: "trudering-open-world.car-damage",
  policeChases: "trudering-open-world.police-chases",
  arrestScene: "trudering-open-world.arrest-scene",
  mapTurns: "trudering-open-world.map-turns",
  speedometer: "trudering-open-world.speedometer",
};

/**
 * The stored choices. A missing or unknown value and a blocked storage give the default. The
 * storage comes from a getter, because reading window.localStorage itself can throw.
 */
export function readOptions(storage: () => Pick<Storage, "getItem">): GameOptions {
  const read = (name: keyof GameOptions) => {
    try {
      const value = storage().getItem(OPTION_STORAGE_KEYS[name]);
      return value === "0" ? false : value === "1" ? true : DEFAULT_OPTIONS[name];
    } catch {
      return DEFAULT_OPTIONS[name];
    }
  };
  return {
    carDamage: read("carDamage"),
    policeChases: read("policeChases"),
    arrestScene: read("arrestScene"),
    mapTurns: read("mapTurns"),
    speedometer: read("speedometer"),
  };
}

export interface OptionStore {
  /** The choices now. */
  readonly current: GameOptions;
  /** Applies a choice at once and stores it for the next visit. */
  set(name: keyof GameOptions, on: boolean): void;
}

export function createOptions(storage: () => Pick<Storage, "getItem" | "setItem">): OptionStore {
  let current = readOptions(storage);
  return {
    get current() {
      return current;
    },
    set(name, on) {
      current = { ...current, [name]: on };
      try {
        storage().setItem(OPTION_STORAGE_KEYS[name], on ? "1" : "0");
      } catch {
        // Blocked or full storage: the choice holds until the page closes.
      }
    },
  };
}
