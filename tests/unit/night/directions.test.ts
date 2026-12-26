// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the stars stand where they stand over Trudering at the chosen moment.
import { describe, expect, it } from "vitest";
import {
  equatorToWorld,
  gridNorth,
  NIGHT,
  precession,
  siderealTime,
  starsToWorld,
  times,
  TRUDERING,
  unit,
  type Vector,
} from "../../../src/night/directions";
import { degreesBetween, horizontalIn, horizontalOf, worldOf } from "./secondMethod";

/** Right ascension and declination of ten stars in the catalogues, J2000, in degrees. */
const STARS: readonly (readonly [string, number, number])[] = [
  ["Polaris", 37.95456, 89.26411],
  ["Capella", 79.17233, 45.99799],
  ["Aldebaran", 68.98016, 16.5093],
  ["Betelgeuse", 88.79294, 7.40706],
  ["Rigel", 78.63447, -8.20164],
  ["Sirius", 101.28716, -16.71612],
  ["Procyon", 114.8255, 5.22499],
  ["Pollux", 116.32896, 28.0262],
  ["Vega", 279.23474, 38.78369],
  ["Deneb", 310.35798, 45.28034],
];

/**
 * Height and true azimuth of the same stars in a published almanac, in degrees, without refraction:
 * US Naval Observatory, https://aa.usno.navy.mil/api/celnav?date=2026-12-18&time=20:30:00&coords=48.12,11.67
 * read on 2026-12-26.
 */
const ALMANAC: Readonly<Record<string, readonly [height: number, azimuth: number]>> = {
  Polaris: [48.739, 0.01],
  Capella: [67.571, 82.913],
  Aldebaran: [53.36, 141.625],
  Betelgeuse: [35.725, 124.342],
  Rigel: [26.908, 143.585],
  Sirius: [8.769, 127.512],
  Procyon: [18.062, 102.836],
  Pollux: [33.344, 83.866],
  Vega: [8.758, 321.085],
  Deneb: [28.717, 307.208],
};

const degrees = ([x, y, z]: Vector) => ({
  ra: (Math.atan2(y, x) * 180) / Math.PI,
  dec: (Math.asin(z) * 180) / Math.PI,
});

describe("the steps, against the worked examples of Meeus, Astronomical Algorithms", () => {
  it("gives the sidereal time at Greenwich (example 12.b)", () => {
    expect(siderealTime(Date.UTC(1987, 3, 10, 19, 21))).toBeCloseTo(128.7378734, 5);
    // Also before the year 2000 the angle is between 0 and 360 degrees.
    expect(siderealTime(Date.UTC(1987, 3, 10))).toBeCloseTo(197.693195, 5);
  });

  it("moves a star with the axis of the Earth (example 21.b, theta Persei)", () => {
    const moment = Date.UTC(2028, 10, 13) + 0.19 * 86_400_000;
    const { ra, dec } = degrees(times(precession(moment), unit(41.054063, 49.22775)));
    expect(ra).toBeCloseTo(41.547214, 5);
    expect(dec).toBeCloseTo(49.348483, 5);
  });
});

describe("the directions in the world", () => {
  it("counts that north of the map grid lies 1.99 degrees east of true north", () => {
    expect(gridNorth(TRUDERING)).toBeCloseTo(1.99, 2);
    expect(gridNorth({ latitude: 48.12, longitude: 9 })).toBe(0);
    expect(gridNorth({ latitude: 48.12, longitude: 6.33 })).toBeCloseTo(-1.99, 2);
  });

  it("has south, up and true north where they belong", () => {
    const world = equatorToWorld(NIGHT, TRUDERING);
    const local = siderealTime(NIGHT) + TRUDERING.longitude;
    // A star on the meridian: due south, 90 degrees - latitude + declination high.
    const south = horizontalIn(times(world, unit(local, 10)));
    expect(south.height).toBeCloseTo(90 - 48.12 + 10, 6);
    expect(south.azimuth).toBeCloseTo(180, 1);
    // The pole is as high as the latitude, a little to the left of -z, the north of the grid.
    const pole = times(world, [0, 0, 1]);
    expect(pole[0]).toBeCloseTo(-Math.cos(48.12 * (Math.PI / 180)) * Math.sin(0.0347), 3);
    expect(pole[1]).toBeCloseTo(Math.sin(48.12 * (Math.PI / 180)), 10);
    expect(pole[2]).toBeLessThan(-0.66);
    // A star six hours before the meridian on the equator rises in the east: at the grid bearing
    // 88.01, which is a little to the north.
    const [x, y, z] = times(world, unit(local + 90, 0));
    expect([x, y]).toEqual([expect.closeTo(1, 2), expect.closeTo(0, 10)]);
    expect(z).toBeCloseTo(-Math.sin(0.0347), 3);
  });

  it.each(STARS)("puts %s where a second method puts it", (_name, ra, dec) => {
    const direction = times(starsToWorld(NIGHT, TRUDERING), unit(ra, dec));
    const expected = horizontalOf(ra, dec, NIGHT);
    expect(expected.height).toBeGreaterThan(5);
    // REQ-075 allows 0.5 degrees; without the precession Orion would be 0.4 degrees off.
    expect(degreesBetween(direction, worldOf(expected))).toBeLessThan(0.02);
    expect(Math.hypot(...direction)).toBeCloseTo(1, 12);
  });

  it.each(STARS)("puts %s where the almanac has it", (name, ra, dec) => {
    const [height, azimuth] = ALMANAC[name] as readonly [number, number];
    const direction = times(starsToWorld(NIGHT, TRUDERING), unit(ra, dec));
    expect(degreesBetween(direction, worldOf({ height, azimuth }))).toBeLessThan(0.03);
  });

  it("shows the sky of 2026-12-18, 21:30 in Trudering", () => {
    expect(new Date(NIGHT).toISOString()).toBe("2026-12-18T20:30:00.000Z");
    const place = (ra: number, dec: number) =>
      horizontalIn(times(starsToWorld(NIGHT, TRUDERING), unit(ra, dec)));
    // Orion stands in the south-east, the Pole Star in the north.
    const betelgeuse = place(88.79294, 7.40706);
    expect(betelgeuse.azimuth).toBeGreaterThan(112.5);
    expect(betelgeuse.azimuth).toBeLessThan(157.5);
    expect(Math.abs(place(37.95456, 89.26411).height - 48.12)).toBeLessThan(1);
  });
});
