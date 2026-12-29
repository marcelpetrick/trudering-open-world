// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-099: what the rest of the game knows of the races (`play.race`); the races load late. */
import type { MapPoint } from "../ui/minimap";

/** What the maps show of the races. */
export interface MapRace {
  /** The start lines of all tracks; none while a race runs. */
  readonly starts: readonly MapPoint[];
  /** While a race runs: the next gate, the gates from there to the finish, and the words for them. */
  readonly round:
    | { readonly goal: MapPoint; readonly route: readonly MapPoint[]; readonly text: string }
    | undefined;
}

export interface RaceDesk {
  /** From the countdown to the finish: an errand waits meanwhile. */
  readonly running: boolean;
  /** The vehicle stands still until go. */
  readonly holds: boolean;
  /** What E and its touch button do now for the races; undefined leaves them to the others. */
  readonly offer: "start" | "stop" | undefined;
  /** E or the touch button; false when it means nothing here. */
  press(): boolean;
  /** Closes the result; false when none shows. */
  close(): boolean;
  readonly map: MapRace;
}
