// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the moon stands in its place, with its phase and the lit side towards the sun.
import { describe, expect, it } from "vitest";
import { NIGHT, TRUDERING, type Vector } from "../../../src/night/directions";
import { moonOf, moonPlace, sunPlace } from "../../../src/night/moon";
import { horizontalIn } from "./secondMethod";

const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe("the moon and the sun, against the worked examples of Meeus, Astronomical Algorithms", () => {
  it("finds the moon from the centre of the Earth (example 47.a)", () => {
    const { longitude, latitude, distance } = moonPlace(Date.UTC(1992, 3, 12));
    expect(Math.abs(longitude - 133.162655)).toBeLessThan(0.02);
    expect(Math.abs(latitude - -3.229126)).toBeLessThan(0.02);
    expect(Math.abs(distance - 368_409.7)).toBeLessThan(100);
  });

  it("finds the sun (example 25.a)", () => {
    const { longitude, latitude, distance } = sunPlace(Date.UTC(1992, 9, 13));
    expect(longitude).toBeCloseTo(199.90988, 3);
    expect(latitude).toBe(0);
    expect(distance / 149_597_870.7).toBeCloseTo(0.99766, 4);
  });

  it.each([
    ["new moon", "2026-12-09T00:52Z", 0],
    ["first quarter", "2026-12-17T05:42Z", 90],
    ["full moon", "2026-12-24T01:28Z", 180],
    ["last quarter", "2026-12-30T18:59Z", 270],
  ])("has the %s of December 2026 at the right time", (_name, time, angle) => {
    const moment = Date.parse(time);
    const between = moonPlace(moment).longitude - sunPlace(moment).longitude;
    // The moon goes 0.05 degrees from the sun in 6 minutes.
    expect(Math.abs(((between - angle + 540) % 360) - 180)).toBeLessThan(0.05);
  });
});

describe("the moon over Trudering", () => {
  const moon = moonOf(NIGHT, TRUDERING);

  it("stands 42.32 degrees high at the true azimuth 227.47", () => {
    const { height, azimuth } = horizontalIn(moon.direction);
    // From JPL Horizons (https://ssd.jpl.nasa.gov/horizons/), read on 2026-12-26: seen from the
    // place, without air. The parallax lowers the moon by 0.7 degrees; without it this would fail.
    expect(Math.abs(height - 42.317)).toBeLessThan(0.05);
    expect(Math.abs(azimuth - 227.466)).toBeLessThan(0.05);
    expect(Math.hypot(...moon.direction)).toBeCloseTo(1, 12);
  });

  it("is 66.6 % lit", () => {
    expect(Math.abs(moon.lit * 100 - 66.6)).toBeLessThan(0.1);
  });

  it("is lit from the side of the sun, which has set in the west", () => {
    expect(Math.hypot(...moon.litSide)).toBeCloseTo(1, 12);
    expect(dot(moon.litSide, moon.direction)).toBeCloseTo(0, 12);
    // To the right of the player who looks at the moon, and down.
    const [x, , z] = moon.direction;
    const right: Vector = [-z / Math.hypot(x, z), 0, x / Math.hypot(x, z)];
    expect(dot(moon.litSide, right)).toBeGreaterThan(0.5);
    expect(moon.litSide[1]).toBeLessThan(0);
  });

  it("is dark at new moon, half lit at the quarters and bright at full moon", () => {
    const lit = (time: string) => moonOf(Date.parse(time), TRUDERING).lit;
    expect(lit("2026-12-09T00:52Z")).toBeLessThan(0.005);
    expect(lit("2026-12-17T05:42Z")).toBeCloseTo(0.5, 2);
    expect(lit("2026-12-24T01:28Z")).toBeGreaterThan(0.995);
    expect(lit("2026-12-30T18:59Z")).toBeCloseTo(0.5, 2);
  });
});
