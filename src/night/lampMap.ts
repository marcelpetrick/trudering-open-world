// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: how strongly the light of the street lamps, which lies in a map of the world from above, shines
 * in the picture that is drawn now. Whoever draws with the map takes the number from here.
 */
import { light } from "../look/light";

let inRoom = false;

/** 0 by day and in a house, 1 at night. */
export const lampMapStrength = (): number => (inRoom ? 0 : light.now.lamps);

/** Draws a room. It has places of its own, so the lamps of the street would shine at random in it. */
export function withoutLampMap(draw: () => void): void {
  inRoom = true;
  try {
    draw();
  } finally {
    inRoom = false;
  }
}
