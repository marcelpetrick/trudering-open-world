// SPDX-License-Identifier: GPL-3.0-or-later
// The letters on the signs of the big map (REQ-063). They are the same in every language; the words
// of the legend beside them are in src/text (REQ-084).
import type { PlaceKind } from "../missions/places";

export const PLACE_LETTERS: Readonly<Record<PlaceKind, string>> = {
  bakery: "B",
  supermarket: "S",
  pharmacy: "P",
  car_repair: "R",
  school: "Sc",
};
/** Bus stop: "Haltestelle". */
export const STOP_LETTER = "H";
/** The tank garage (REQ-105). */
export const GARAGE_LETTER = "T";
