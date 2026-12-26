// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: from a place in a star catalogue to a direction in the world, for a moment and a place on
 * the Earth. The formulas are those of J. Meeus, Astronomical Algorithms, chapters 12, 13 and 21.
 *
 * Left out, because each is below 0.05 degrees: nutation, aberration, the own motion of the stars
 * since 2000, and the 69 seconds between the clock and the even time of the orbits. Refraction is
 * left out, too: it lifts a star by 0.1 degrees when it is 9 degrees high, and by 0.5 degrees at
 * the horizon.
 */

const RAD = Math.PI / 180;

/** Three numbers. In the world x goes east, y up and -z north of the map grid (docs/tech.md, B3). */
export type Vector = readonly [number, number, number];
/** Three rows. */
export type Matrix = readonly [Vector, Vector, Vector];

/** A place on the Earth in degrees; east is positive. */
export interface Place {
  readonly latitude: number;
  readonly longitude: number;
}

export const TRUDERING: Place = { latitude: 48.12, longitude: 11.67 };

/** The moment of the night: 2026-12-18, 20:30 UTC, which is 21:30 in Trudering (docs/plan.md). */
export const NIGHT = Date.UTC(2026, 11, 18, 20, 30);

/** The map grid (EPSG:25832) points to true north on this meridian. */
const GRID_MERIDIAN = 9;

const daysSince2000 = (moment: number) => moment / 86_400_000 - 10_957.5;
/** Centuries of 36,525 days since the start of 2000; `moment` is in milliseconds, as in Date. */
export const centuriesSince2000 = (moment: number) => daysSince2000(moment) / 36_525;

/** The direction of length 1 to a right ascension and a declination in degrees. */
export function unit(ra: number, dec: number): Vector {
  const flat = Math.cos(dec * RAD);
  return [flat * Math.cos(ra * RAD), flat * Math.sin(ra * RAD), Math.sin(dec * RAD)];
}

export const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const times = (matrix: Matrix, vector: Vector): Vector => [
  dot(matrix[0], vector),
  dot(matrix[1], vector),
  dot(matrix[2], vector),
];

/** `a` times the vector `from` plus `b` times the vector `to`. */
export const mix = (a: number, from: Vector, b: number, to: Vector): Vector => [
  a * from[0] + b * to[0],
  a * from[1] + b * to[1],
  a * from[2] + b * to[2],
];

/** The matrix that does `second` after `first`. */
function after(second: Matrix, [a, b, c]: Matrix): Matrix {
  const row = ([x, y, z]: Vector) => mix(1, mix(x, a, y, b), z, c);
  return [row(second[0]), row(second[1]), row(second[2])];
}

/** Mean sidereal time at Greenwich in degrees from 0 to 360. */
export function siderealTime(moment: number): number {
  const t = centuriesSince2000(moment);
  const angle = 280.46061837 + 360.98564736629 * daysSince2000(moment) + 0.000387933 * t * t;
  return ((angle % 360) + 360) % 360;
}

/** Turns directions of the year 2000 to the equator of the moment: the axis of the Earth moves. */
export function precession(moment: number): Matrix {
  const t = centuriesSince2000(moment);
  const angle = (a: number, b: number, c: number) => (((a + (b + c * t) * t) * t) / 3600) * RAD;
  const zeta = angle(2306.2181, 0.30188, 0.017998);
  const z = angle(2306.2181, 1.09468, 0.018203);
  const theta = angle(2004.3109, -0.42665, -0.041833);
  const [sinZeta, cosZeta] = [Math.sin(zeta), Math.cos(zeta)];
  const [sinZ, cosZ] = [Math.sin(z), Math.cos(z)];
  const [sinTheta, cosTheta] = [Math.sin(theta), Math.cos(theta)];
  return [
    [
      cosZeta * cosTheta * cosZ - sinZeta * sinZ,
      -sinZeta * cosTheta * cosZ - cosZeta * sinZ,
      -sinTheta * cosZ,
    ],
    [
      cosZeta * cosTheta * sinZ + sinZeta * cosZ,
      -sinZeta * cosTheta * sinZ + cosZeta * cosZ,
      -sinTheta * sinZ,
    ],
    [cosZeta * sinTheta, -sinZeta * sinTheta, cosTheta],
  ];
}

/** So many degrees the north of the map grid lies east of true north. */
export function gridNorth({ latitude, longitude }: Place): number {
  const east = Math.tan((longitude - GRID_MERIDIAN) * RAD);
  return Math.atan(east * Math.sin(latitude * RAD)) / RAD;
}

/** Turns directions of the equator of the moment into directions in the world. */
export function equatorToWorld(moment: number, place: Place): Matrix {
  const local = siderealTime(moment) + place.longitude;
  const up = unit(local, place.latitude);
  const north = unit(local + 180, 90 - place.latitude);
  const east = unit(local + 90, 0);
  const turn = gridNorth(place) * RAD;
  return [
    mix(Math.cos(turn), east, -Math.sin(turn), north),
    up,
    mix(-Math.cos(turn), north, -Math.sin(turn), east),
  ];
}

/** Turns directions of a star catalogue (J2000) into directions in the world. */
export const starsToWorld = (moment: number, place: Place): Matrix =>
  after(equatorToWorld(moment, place), precession(moment));
