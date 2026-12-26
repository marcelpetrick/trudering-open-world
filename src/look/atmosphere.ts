// SPDX-License-Identifier: GPL-3.0-or-later
import type { Color } from "three";

/**
 * Light and air per quality. Low keeps the earlier cost: a flat sky colour, the hemisphere fill and
 * the sun. High adds the sky dome and a little of its blue light, and has a stronger sun: a place in
 * the sun gets about three times the light of one in the shade (REQ-079). Its fog takes the sky's
 * horizon colour times fogTint. The exposure belongs to the tone curve (grade.ts). Distances in metres, intensities as three.js light intensities.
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
  },
} as const;

/** Use the horizon hue while keeping the distant haze within the scene's linear colour range. */
export function horizonFog(sky: Color, tint: number) {
  return sky.clone().multiplyScalar(tint / Math.max(1, Math.max(sky.r, sky.g, sky.b) * tint));
}
