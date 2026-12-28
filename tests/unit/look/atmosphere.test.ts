// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { Color } from "three";
import { ATMOSPHERE_PRESETS, airAt, horizonFog } from "../../../src/look/atmosphere";
import { DAY } from "../../../src/look/light";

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
    fill: [0xdce9ff, 0xa39a81],
    nightFill: 2,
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
    fill: undefined,
    nightFill: 1,
  });
});

const NIGHT = {
  ...{ ...DAY, skyColour: 0x102030, groundColour: 0x203040 },
  ...{ haze: 0x0a1020, exposure: 0.5, sky: 0.25 },
};

it("REQ-075 low keeps its own fill by day and takes twice that of the night", () => {
  // High has the light of the sky as well; without it a wall in the shade would be black on low.
  expect(airAt("low", DAY)).toEqual({
    ...{ exposure: 0.88, hemisphere: 1.65, environment: 0 },
    ...{ skyColour: 0xdce9ff, groundColour: 0xa39a81 },
  });
  expect(airAt("low", NIGHT)).toEqual({
    ...{ exposure: 0.44, hemisphere: 1.65 / 2, environment: 0 },
    ...{ skyColour: 0x102030, groundColour: 0x203040 },
  });
});

it("REQ-075 high dims its baked light with a number, by day it is as before", () => {
  expect(airAt("high", DAY)).toEqual({
    ...{ exposure: 0.87, hemisphere: 1.6, environment: 0.05 },
    ...{ skyColour: DAY.skyColour, groundColour: DAY.groundColour },
  });
  expect(airAt("high", NIGHT)).toEqual({
    ...{ exposure: 0.435, hemisphere: 0.4, environment: 0.0125 },
    ...{ skyColour: 0x102030, groundColour: 0x203040 },
  });
});

it("keeps the sampled sky hue and caps fog radiance before tone mapping", () => {
  const bright = new Color(2, 4, 8);
  expect(horizonFog(bright, 0.5).toArray()).toEqual([0.25, 0.5, 1]);
  expect(bright.toArray()).toEqual([2, 4, 8]);
  expect(horizonFog(new Color(0.25, 0.5, 0.75), 0.5).toArray()).toEqual([0.125, 0.25, 0.375]);
  expect(horizonFog(new Color(0, 0, 0), 0.5).toArray()).toEqual([0, 0, 0]);
});
