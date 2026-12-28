// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the light of the night comes from the moon, dim and blue, and the lamps are on.
import { Color } from "three";
import { expect, it } from "vitest";
import { DAY } from "../../../src/look/light";
import { NIGHT, TRUDERING } from "../../../src/night/directions";
import { moonOf } from "../../../src/night/moon";
import { moonlight } from "../../../src/night/moonlight";

const moon = moonOf(NIGHT, TRUDERING);
const night = moonlight(moon);

it("comes from the moon, far enough away for the maps of the shadows", () => {
  const { x, y, z } = night.toSun;
  expect(Math.hypot(x, y, z)).toBeCloseTo(230, 9);
  [x, y, z].forEach((part, axis) => expect(part / 230).toBeCloseTo(moon.direction[axis] ?? 9, 12));
});

it("is dimmer than the day in each part, and blue", () => {
  for (const part of ["sun", "sky", "unlit"] as const) {
    expect(night[part], part).toBeGreaterThan(0);
    expect(night[part], part).toBeLessThan(0.5 * DAY[part]);
  }
  for (const part of ["sunColour", "skyColour", "haze"] as const) {
    const { r, b } = new Color(night[part]);
    expect(b, part).toBeGreaterThan(r);
  }
  expect(night.lamps).toBe(1);
});
