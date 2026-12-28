// SPDX-License-Identifier: GPL-3.0-or-later
import type { Color } from "three";
import type { LightState } from "./light";
import type { QualitySetting } from "./quality";

/**
 * Light and air per quality. Low keeps the earlier cost: the hemisphere fill, in colours of its own by
 * day, and the sun. High adds the sky dome and a little of its blue light, and has a stronger sun: a place in
 * the sun gets about three times the light of one in the shade (REQ-079). Its fog takes the sky's
 * horizon colour times fogTint. At night low has twice the fill, because it has no light of the dome. The exposure belongs to the tone curve (grade.ts). Distances in metres, intensities as three.js light intensities.
 */
export const ATMOSPHERE_PRESETS = {
  low: {
    fogColor: 0xadc9df,
    fogDensity: 0.00165,
    fogTint: 1,
    exposure: 0.88,
    far: 1400,
    sun: 2.1,
    hemisphere: 1.65,
    environment: 0,
    fill: [0xdce9ff, 0xa39a81],
    nightFill: 2,
  },
  high: {
    fogColor: 0xadc9df,
    fogDensity: 0.00135,
    fogTint: 0.62,
    exposure: 0.87,
    far: 1400,
    sun: 4,
    hemisphere: 1.6,
    environment: 0.05,
    fill: undefined,
    nightFill: 1,
  },
} as const;

/** What the renderer and the fill take from the state of the light (REQ-075, REQ-079). */
export function airAt(quality: QualitySetting, now: LightState) {
  const day = ATMOSPHERE_PRESETS[quality];
  const byDay = now.haze === undefined;
  const own = byDay ? day.fill : undefined;
  const [skyColour, groundColour] = own ?? [now.skyColour, now.groundColour];
  return {
    exposure: day.exposure * now.exposure,
    hemisphere: day.hemisphere * now.sky * (byDay ? 1 : day.nightFill),
    environment: day.environment * now.sky,
    ...{ skyColour, groundColour },
  };
}

/** Use the horizon hue while keeping the distant haze within the scene's linear colour range. */
export function horizonFog(sky: Color, tint: number) {
  return sky.clone().multiplyScalar(tint / Math.max(1, Math.max(sky.r, sky.g, sky.b) * tint));
}
