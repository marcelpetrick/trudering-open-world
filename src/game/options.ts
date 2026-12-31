// SPDX-License-Identifier: GPL-3.0-or-later
// The player's choices of the options menu (REQ-052, A-49). Pure: the browser storage is passed
// in. The game code reads `current` at the moment it needs a choice, so a change counts at once.
import { TIMES, type TimeOfDay } from "../night/timeOfDay";
import { TEXT_SIZES, type TextSizeChoice } from "../ui/textSize";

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
  /** A picture on the move may get smaller when the graphics card is too slow (REQ-073). */
  readonly smoothPicture: boolean;
}

export const DEFAULT_OPTIONS: GameOptions = {
  carDamage: true,
  policeChases: true,
  arrestScene: true,
  mapTurns: true,
  speedometer: true,
  smoothPicture: true,
};

/** The key of each choice in localStorage: "1" on, "0" off. */
export const OPTION_STORAGE_KEYS: Readonly<Record<keyof GameOptions, string>> = {
  carDamage: "trudering-open-world.car-damage",
  policeChases: "trudering-open-world.police-chases",
  arrestScene: "trudering-open-world.arrest-scene",
  mapTurns: "trudering-open-world.map-turns",
  speedometer: "trudering-open-world.speedometer",
  smoothPicture: "trudering-open-world.smooth-picture",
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
    smoothPicture: read("smoothPicture"),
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

/** REQ-029, REQ-072: the technical details: the frame rate box in the corner, and the title. */
export const FPS_BOX_SIZES = ["off", "small", "large"] as const;
export type FpsBoxSize = (typeof FPS_BOX_SIZES)[number];

/** REQ-072: the choices about the looks of the interface; unlike the others they are not on/off. */
export interface DisplayOptions {
  readonly textSize: TextSizeChoice;
  readonly fpsBox: FpsBoxSize;
  /** REQ-075: day or night. */
  readonly time: TimeOfDay;
}

export const DEFAULT_DISPLAY: DisplayOptions = { textSize: "auto", fpsBox: "small", time: "day" };

export const DISPLAY_STORAGE_KEYS: Readonly<Record<keyof DisplayOptions, string>> = {
  textSize: "trudering-open-world.text-size",
  fpsBox: "trudering-open-world.fps-box",
  time: "trudering-open-world.time-of-day",
};

export const DISPLAY_CHOICES: {
  readonly [name in keyof DisplayOptions]: readonly DisplayOptions[name][];
} = { textSize: ["auto", ...TEXT_SIZES], fpsBox: FPS_BOX_SIZES, time: TIMES };

export interface DisplayStore {
  /** The choices now. */
  readonly current: DisplayOptions;
  /** Applies a choice at once and stores it for the next visit. */
  set<Name extends keyof DisplayOptions>(name: Name, value: DisplayOptions[Name]): void;
}

export function createDisplayOptions(
  storage: () => Pick<Storage, "getItem" | "setItem">,
): DisplayStore {
  const read = <Name extends keyof DisplayOptions>(name: Name): DisplayOptions[Name] => {
    let stored: string | null = null;
    try {
      stored = storage().getItem(DISPLAY_STORAGE_KEYS[name]);
    } catch {
      // Blocked storage: the default holds.
    }
    const choices: readonly DisplayOptions[Name][] = DISPLAY_CHOICES[name];
    return choices.find((choice) => String(choice) === stored) ?? DEFAULT_DISPLAY[name];
  };
  let current: DisplayOptions = {
    textSize: read("textSize"),
    fpsBox: read("fpsBox"),
    time: read("time"),
  };
  return {
    get current() {
      return current;
    },
    set(name, value) {
      current = { ...current, [name]: value };
      try {
        storage().setItem(DISPLAY_STORAGE_KEYS[name], String(value));
      } catch {
        // Blocked or full storage: the choice holds until the page closes.
      }
    },
  };
}
