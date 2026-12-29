// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-104: what the race tells the views, the sounds and the results. All of it is data; the words are theirs. */

/** One line of the results. Who gave up has no place and no time. */
export interface Standing {
  /** The number of the racer: 0 is red, 1 is blue. */
  readonly racer: number;
  /** From 1 on; racers with the same time share it. */
  readonly place: number | undefined;
  /** For all laps (s). */
  readonly seconds: number | undefined;
}

/** `seconds` is the time of the crossing on the shared clock. */
export type CityRaceEvent =
  /** The countdown says 5, 4, 3, 2, 1. */
  | { readonly kind: "count"; readonly left: number }
  /** The countdown says START: the cars go and the clock begins. */
  | { readonly kind: "start" }
  /** A checkpoint, or gate 0 when the racer goes over the start line for the first time. */
  | {
      readonly kind: "gate";
      readonly racer: number;
      readonly gate: number;
      readonly seconds: number;
    }
  /** A full lap; the last one comes together with `finish`. */
  | { readonly kind: "lap"; readonly racer: number; readonly lap: number; readonly seconds: number }
  | {
      readonly kind: "finish";
      readonly racer: number;
      readonly place: number;
      readonly seconds: number;
    }
  /** These racers have the same time; it follows their `finish`. */
  | { readonly kind: "draw"; readonly racers: readonly number[]; readonly place: number }
  | { readonly kind: "gaveUp"; readonly racer: number }
  /** Nobody races any more: the names may be typed now. The best comes first. */
  | { readonly kind: "results"; readonly standings: readonly Standing[] };
