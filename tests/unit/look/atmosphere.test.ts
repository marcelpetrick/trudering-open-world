// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { Color } from "three";
import { ATMOSPHERE_PRESETS, horizonFog } from "../../../src/look/atmosphere";

it("keeps the earlier light and fog on low and adds the sky light on high", () => {
  expect(ATMOSPHERE_PRESETS.low).toEqual({
    fogColor: 0xadc9df,
    fogDensity: 0.00165,
    fogTint: 1,
    exposure: 1.15,
    far: 1400,
    sun: 2.1,
    hemisphere: 1.65,
    environment: 0,
  });
  expect(ATMOSPHERE_PRESETS.high).toEqual({
    fogColor: 0xadc9df,
    fogDensity: 0.00135,
    fogTint: 0.62,
    exposure: 0.85,
    far: 1400,
    sun: 3,
    hemisphere: 0.95,
    environment: 0.14,
  });
});

it("keeps the sampled sky hue and caps fog radiance before tone mapping", () => {
  const bright = new Color(2, 4, 8);
  expect(horizonFog(bright, 0.5).toArray()).toEqual([0.25, 0.5, 1]);
  expect(bright.toArray()).toEqual([2, 4, 8]);
  expect(horizonFog(new Color(0.25, 0.5, 0.75), 0.5).toArray()).toEqual([0.125, 0.25, 0.375]);
  expect(horizonFog(new Color(0, 0, 0), 0.5).toArray()).toEqual([0, 0, 0]);
});
