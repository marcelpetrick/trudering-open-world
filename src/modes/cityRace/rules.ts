// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-104: the rules of the city race (docs/split-screen-design.md, section 3.3). */
import type { Rules } from "../rules";

/** The owner lists the keys of the race and the ways to go on; everything else is off. */
export const CITY_RACE_RULES: Rules = {
  ...{ repair: false, newCarAfterWreck: false, clearsCars: false, boostInVehicle: true },
  ...{ races: false, police: true, question: false },
  // In half the height the sky, the arrow and the whole vehicle have room.
  chase: ({ maxSpeed, camera: { rate, distance, height, target } }) => ({
    maxSpeed,
    camera: { rate, distance: (4 / 3) * distance, height: 0.87 * height, target: target + 0.3 },
  }),
  seats: new Set(["walk", "hatchback", "buggy", "tank", "bus", "bicycle"]),
  // Giving up and the pause get their actions with the keys of red and blue (section 5.1).
  actions: new Set(["move", "turn", "run", "boost", "handbrake", "fire", "enter", "use", "sound"]),
};
