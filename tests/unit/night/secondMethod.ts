// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: a second way from a place in the catalogue to a direction in the world, for the tests. It
 * shares no code and no formula with src/night: the precession goes along the ecliptic, the sidereal
 * time comes from the rotation angle of the Earth (IAU 2006), and the rest is spherical
 * trigonometry with angles instead of matrices.
 */
const RAD = Math.PI / 180;
const sin = (degrees: number) => Math.sin(degrees * RAD);
const cos = (degrees: number) => Math.cos(degrees * RAD);
const tan = (degrees: number) => Math.tan(degrees * RAD);
const asin = (value: number) => Math.asin(value) / RAD;
const atan2 = (y: number, x: number) => Math.atan2(y, x) / RAD;

/** Trudering, and its grid north, as docs/plan.md has them. */
const LATITUDE = 48.12;
const LONGITUDE = 11.67;
const GRID_NORTH = 1.99;

type Direction = readonly [number, number, number];
export interface Horizontal {
  /** Degrees above the horizon, without refraction. */
  readonly height: number;
  /** Degrees from true north over east. */
  readonly azimuth: number;
}

/** Height and true azimuth of a place in the catalogue (J2000, degrees). */
export function horizontalOf(ra: number, dec: number, moment: number): Horizontal {
  const days = moment / 86_400_000 + 2_440_587.5 - 2_451_545;
  const t = days / 36_525;
  const tiltThen = 23.4392911;
  const longitude = atan2(sin(ra) * cos(tiltThen) + tan(dec) * sin(tiltThen), cos(ra));
  const latitude = asin(sin(dec) * cos(tiltThen) - cos(dec) * sin(tiltThen) * sin(ra));
  const moved = longitude + (5029.0966 * t + 1.11113 * t * t) / 3600;
  const tilt = tiltThen - (46.815 * t) / 3600;
  const raNow = atan2(sin(moved) * cos(tilt) - tan(latitude) * sin(tilt), cos(moved));
  const decNow = asin(sin(latitude) * cos(tilt) + cos(latitude) * sin(tilt) * sin(moved));
  const turns = 0.779057273264 + 0.00273781191135448 * days + (days % 1);
  const greenwich = 360 * turns + (0.014506 + 4612.156534 * t + 1.3915817 * t * t) / 3600;
  const hour = greenwich + LONGITUDE - raNow;
  return {
    height: asin(sin(LATITUDE) * sin(decNow) + cos(LATITUDE) * cos(decNow) * cos(hour)),
    azimuth: atan2(sin(hour), cos(hour) * sin(LATITUDE) - tan(decNow) * cos(LATITUDE)) + 180,
  };
}

/** The direction in the world: x east, y up, -z north of the map grid (docs/tech.md, B3). */
export function worldOf({ height, azimuth }: Horizontal): Direction {
  const bearing = azimuth - GRID_NORTH;
  return [cos(height) * sin(bearing), sin(height), -cos(height) * cos(bearing)];
}

/** The way back from the world to height and true azimuth. */
export function horizontalIn([x, y, z]: Direction): Horizontal {
  return { height: asin(y), azimuth: (atan2(x, -z) + GRID_NORTH + 360) % 360 };
}

/** Degrees between two directions of length 1. */
export function degreesBetween(a: Direction, b: Direction): number {
  return 2 * asin(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2);
}
