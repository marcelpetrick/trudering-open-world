// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: the light of the night. The moon takes the place of the sun in the one state of the light
 * (src/look/light.ts), so it casts the shadows. It is brighter than a real night: the player must see
 * where to go without a lamp.
 */
import type { LightState } from "../look/light";
import type { Moon } from "./moon";

/** From the middle of the shadows to the moon (m): it stands low, so it needs more than the sun. */
const AWAY = 230;

export function moonlight({ direction: [x, y, z] }: Pick<Moon, "direction">): LightState {
  return {
    toSun: { x: x * AWAY, y: y * AWAY, z: z * AWAY },
    sunColour: 0xa9c6ff,
    skyColour: 0x8aa6e6,
    groundColour: 0x39425c,
    sun: 0.3,
    sky: 0.32,
    haze: 0x141d31,
    exposure: 1,
    unlit: 0.25,
    lamps: 1,
  };
}
