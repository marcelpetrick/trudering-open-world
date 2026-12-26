// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { Color } from "three";
import { ATMOSPHERE_PRESETS, horizonFog } from "../../../src/look/atmosphere";

it("REQ-079 has a flat sky on low, and a strong sun with a soft fill and the sky light on high", () => {
  expect(ATMOSPHERE_PRESETS.low).toEqual({
    fogColor: 0xadc9df,
    fogDensity: 0.00165,
    fogTint: 1,
    exposure: 0.88,
    far: 1400,
    sun: 2.1,
    hemisphere: 1.65,
    environment: 0,
  });
  expect(ATMOSPHERE_PRESETS.high).toEqual({
    fogColor: 0xadc9df,
    fogDensity: 0.00135,
    fogTint: 0.62,
    exposure: 0.87,
    far: 1400,
    sun: 4,
    hemisphere: 1.6,
    environment: 0.05,
  });
});

it("keeps the sampled sky hue and caps fog radiance before tone mapping", () => {
  const bright = new Color(2, 4, 8);
  expect(horizonFog(bright, 0.5).toArray()).toEqual([0.25, 0.5, 1]);
  expect(bright.toArray()).toEqual([2, 4, 8]);
  expect(horizonFog(new Color(0.25, 0.5, 0.75), 0.5).toArray()).toEqual([0.125, 0.25, 0.375]);
  expect(horizonFog(new Color(0, 0, 0), 0.5).toArray()).toEqual([0, 0, 0]);
});
