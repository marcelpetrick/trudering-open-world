// SPDX-License-Identifier: GPL-3.0-or-later
import type { Color } from "three";

/**
 * Light and air per quality. Low keeps the earlier look and cost: a flat sky colour, the
 * hemisphere fill and the sun of D-012. High adds the sky dome and its environment light, so
 * the hemisphere fill is small; its fog takes the sky's horizon colour times fogTint.
 * Distances in metres, intensities as three.js light intensities.
 */
export const ATMOSPHERE_PRESETS = {
  low: {
    fogColor: 0xadc9df,
    fogDensity: 0.00165,
    fogTint: 1,
    exposure: 1.15,
    far: 1400,
    sun: 2.1,
    hemisphere: 1.65,
    environment: 0,
  },
  high: {
    fogColor: 0xadc9df,
    fogDensity: 0.00135,
    fogTint: 0.62,
    exposure: 0.85,
    far: 1400,
    sun: 3,
    hemisphere: 0.95,
    environment: 0.14,
  },
} as const;

/** Use the horizon hue while keeping the distant haze within the scene's linear colour range. */
export function horizonFog(sky: Color, tint: number) {
  return sky.clone().multiplyScalar(tint / Math.max(1, Math.max(sky.r, sky.g, sky.b) * tint));
}
