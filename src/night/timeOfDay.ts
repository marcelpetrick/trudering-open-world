// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: switches between day and night. The code and the stars of the night load when it is chosen
 * for the first time; then they stay, because they are small. REQ-080: without them the day stays.
 */
import type { Object3D } from "three";
import { optional } from "../guard/files";
import type { StreetLamps } from "../look/lampLight";
import { DAY, light, type LightState } from "../look/light";

export const TIMES = ["day", "night"] as const;
export type TimeOfDay = (typeof TIMES)[number];

/** Whether every player has the night. */
const COMPLETE = true;

/**
 * The time to start with, and whether the menu offers the choice. `?time=night` or `?time=day` in the
 * address wins for this visit; `?time` alone starts as the last visit ended.
 */
export function startTime(search: string, stored: TimeOfDay, complete = COMPLETE) {
  const asked = new URLSearchParams(search).get("time");
  const menu = complete || asked !== null;
  const start = TIMES.find((time) => time === asked) ?? (menu ? stored : "day");
  return { start, menu };
}

export interface NightParts {
  readonly sky: Object3D;
  readonly light: LightState;
  readonly lamps: StreetLamps;
}

export interface TimeOfDayHost {
  readonly open: () => Promise<NightParts>;
  /** Has the shaders of the new sky built, so that the first picture does not wait for them. */
  readonly compile: (sky: Object3D) => Promise<unknown>;
  /** Puts this sky and its lamps in place of the day; without them the day comes back. */
  readonly cover: (sky: Object3D | undefined, lamps: StreetLamps | undefined) => void;
  readonly missing: (text: string) => void;
  /** Stores what the player chose, for the next visit. */
  readonly keep: (time: TimeOfDay) => void;
}

export function createTimeOfDay({ open, compile, cover, missing, keep }: TimeOfDayHost) {
  let night: Promise<NightParts> | undefined;
  let shown: TimeOfDay = "day";
  /** The last choice; an older one that is still loading does not count any more. */
  let wish: TimeOfDay = shown;

  async function load() {
    const parts = await open();
    await compile(parts.sky);
    return parts;
  }

  async function set(time: TimeOfDay): Promise<boolean> {
    wish = time;
    const parts =
      time === "night"
        ? await optional("The night", () => (night ??= load()), undefined, missing)
        : { sky: undefined, light: DAY, lamps: undefined };
    if (!parts) {
      night = undefined;
      return wish !== time;
    }
    if (shown === time || wish !== time) return true;
    shown = time;
    cover(parts.sky, parts.lamps);
    light.set(parts.light);
    return true;
  }

  return {
    /** What shows now. */
    get now(): TimeOfDay {
      return shown;
    },
    /** Resolves when this time shows, or a later choice; with false when it does not load. */
    set,
    /** The choice of the player in the menu: as `set`, and kept for the next visit. */
    choose: async (time: TimeOfDay): Promise<boolean> => {
      const done = await set(time);
      if (done) keep(shown);
      return done;
    },
  };
}
