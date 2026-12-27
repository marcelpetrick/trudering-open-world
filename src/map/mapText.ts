// SPDX-License-Identifier: GPL-3.0-or-later
// All texts of the big map and of the line about the way (REQ-063), in one table, so that a language
// is one more table. Lengths, names of streets and names of shops come in from outside.
import type { PlaceKind } from "../missions/places";

export const MAP_TEXT = {
  title: "Map",
  zoomOut: "Zoom out",
  zoomIn: "Zoom in",
  centre: "Centre on me",
  close: "Close",
  canvas:
    "Map, north up. Arrow keys move it, plus and minus zoom, Home centres it on you, Enter sets a goal in the middle or takes it away.",
  credit:
    "Map data: © OpenStreetMap contributors (ODbL), Bayerische Vermessungsverwaltung (CC BY 4.0)",
  /** What the marks mean, in the legend. */
  you: "you",
  vehicle: "your vehicle",
  police: "police",
  errand: "errand",
  own: "your goal",
  stop: "bus stop",
  /** The letter on the sign of a bus stop: "Haltestelle". */
  stopLetter: "H",
  /** The letter and the word for each kind of place. */
  kinds: {
    bakery: ["B", "bakery"],
    supermarket: ["S", "supermarket"],
    pharmacy: ["P", "pharmacy"],
    car_repair: ["R", "car repair"],
    school: ["Sc", "school"],
  } satisfies Readonly<Record<PlaceKind, readonly [letter: string, word: string]>>,
  /** The line about the way. */
  choose: "Click or tap the map to set a goal.",
  yourGoal: "Your goal",
  searching: (goal: string) => `${goal}: looking for the way …`,
  way: (goal: string, length: string) => `${goal}: ${length}`,
  nextNow: (street: string) => `next: ${street} now`,
  nextIn: (street: string, length: string) => `next: ${street} in ${length}`,
  ownWaits: "your own goal waits",
  /** The answers to a choice on the map. */
  goalSet: "Goal set. Choose it again to take it away.",
  goalAway: "Goal taken away.",
  errandFirst: "The next stop of the errand is the goal. Stop or finish the errand first.",
} as const;
