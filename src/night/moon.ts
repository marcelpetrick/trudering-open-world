// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: where the moon stands for a player, how much of it is lit, and on which side. The largest
 * terms of J. Meeus, Astronomical Algorithms, chapters 25 (sun) and 47 (moon) put it within 0.06
 * degrees of a longer series.
 */
import {
  centuriesSince2000,
  dot,
  equatorToWorld,
  mix,
  times,
  unit,
  type Matrix,
  type Place,
  type Vector,
} from "./directions";

const RAD = Math.PI / 180;
const sin = (degrees: number) => Math.sin(degrees * RAD);
const cos = (degrees: number) => Math.cos(degrees * RAD);

/** The radius of the Earth and the mean distance of the sun, in kilometres. */
const EARTH = 6371;
const SUN = 149_597_870.7;

/** A place seen from the centre of the Earth: degrees along and above the ecliptic, kilometres. */
export interface EclipticPlace {
  readonly longitude: number;
  readonly latitude: number;
  readonly distance: number;
}

/**
 * How often each angle counts: moon from sun, sun from its nearest point, moon from its nearest
 * point, moon from the ecliptic. Then the degrees of longitude and the kilometres.
 */
type Term = readonly [number, number, number, number, number, number];
const LONGITUDE: readonly Term[] = [
  [0, 0, 1, 0, 6.288774, -20905.355],
  [2, 0, -1, 0, 1.274027, -3699.111],
  [2, 0, 0, 0, 0.658314, -2955.968],
  [0, 0, 2, 0, 0.213618, -569.925],
  [0, 1, 0, 0, -0.185116, 48.888],
  [0, 0, 0, 2, -0.114332, -3.149],
  [2, 0, -2, 0, 0.058793, 246.158],
  [2, -1, -1, 0, 0.057066, -152.138],
  [2, 0, 1, 0, 0.053322, -170.733],
  [2, -1, 0, 0, 0.045758, -204.586],
  [0, 1, -1, 0, -0.040923, -129.62],
  [1, 0, 0, 0, -0.03472, 108.743],
  [0, 1, 1, 0, -0.030383, 104.755],
  [2, 0, 0, -2, 0.015327, 10.321],
  [0, 0, 1, 2, -0.012528, 0],
  [0, 0, 1, -2, 0.01098, 79.661],
  [4, 0, -1, 0, 0.010675, -34.782],
  [0, 0, 3, 0, 0.010034, -23.21],
];
/** The same four angles, then the degrees of latitude. */
const LATITUDE: readonly (readonly [number, number, number, number, number])[] = [
  [0, 0, 0, 1, 5.128122],
  [0, 0, 1, 1, 0.280602],
  [0, 0, 1, -1, 0.277693],
  [2, 0, 0, -1, 0.173237],
  [2, 0, -1, 1, 0.055413],
  [2, 0, -1, -1, 0.046271],
  [2, 0, 0, 1, 0.032573],
  [0, 0, 2, 1, 0.017198],
  [2, 0, 1, -1, 0.009266],
  [0, 0, 2, -1, 0.008822],
  [2, -1, 0, -1, 0.008216],
];

/** The moon, seen from the centre of the Earth. */
export function moonPlace(moment: number): EclipticPlace {
  const t = centuriesSince2000(moment);
  const fromSun = 297.8501921 + (445267.1114034 - 0.0018819 * t) * t;
  const sunAngle = 357.5291092 + 35999.0502909 * t;
  const moonAngle = 134.9633964 + (477198.8675055 + 0.0087414 * t) * t;
  const fromEcliptic = 93.272095 + (483202.0175233 - 0.0036539 * t) * t;
  let longitude = 218.3164477 + (481267.88123421 - 0.0015786 * t) * t;
  let latitude = 0;
  let distance = 385000.56;
  const angle = (a: number, b: number, c: number, d: number) =>
    a * fromSun + b * sunAngle + c * moonAngle + d * fromEcliptic;
  for (const [a, b, c, d, degrees, kilometres] of LONGITUDE) {
    longitude += degrees * sin(angle(a, b, c, d));
    distance += kilometres * cos(angle(a, b, c, d));
  }
  for (const [a, b, c, d, degrees] of LATITUDE) latitude += degrees * sin(angle(a, b, c, d));
  return { longitude: ((longitude % 360) + 360) % 360, latitude, distance };
}

/** The sun, seen from the centre of the Earth. */
export function sunPlace(moment: number): EclipticPlace {
  const t = centuriesSince2000(moment);
  const mean = 357.52911 + 35999.05029 * t;
  const centre =
    (1.914602 - 0.004817 * t) * sin(mean) + 0.019993 * sin(2 * mean) + 0.000289 * sin(3 * mean);
  const longitude = 280.46646 + 36000.76983 * t + centre;
  const flat = 0.016708634 - 0.000042037 * t;
  const distance = (SUN * (1 - flat * flat)) / (1 + flat * cos(mean + centre));
  return { longitude: ((longitude % 360) + 360) % 360, latitude: 0, distance };
}

export interface Moon {
  /** Where it stands in the world, length 1. */
  readonly direction: Vector;
  /**
   * The lit share of its disc, 0 at new moon and 1 at full moon. As in an almanac it is that for the
   * centre of the Earth; a player sees at most 0.01 more or less.
   */
  readonly lit: number;
  /** From the middle of the disc to the middle of its lit edge: across `direction`, length 1. */
  readonly litSide: Vector;
}

/** The moon for a player at `place`: up to a degree lower than from the centre of the Earth. */
export function moonOf(moment: number, place: Place): Moon {
  const t = centuriesSince2000(moment);
  const tilt = 23.4392911 - 0.0130042 * t;
  const toEquator: Matrix = [
    [1, 0, 0],
    [0, cos(tilt), -sin(tilt)],
    [0, sin(tilt), cos(tilt)],
  ];
  const world = equatorToWorld(moment, place);
  const inWorld = ({ longitude, latitude }: EclipticPlace) =>
    times(world, times(toEquator, unit(longitude, latitude)));
  const [moon, sun] = [moonPlace(moment), sunPlace(moment)];
  const fromCentre = inWorld(moon);
  // From the moon to the sun.
  const toSun = ofLength1(mix(sun.distance, inWorld(sun), -moon.distance, fromCentre));
  // The player stands one radius of the Earth above its centre.
  const direction = ofLength1(mix(moon.distance, fromCentre, -EARTH, [0, 1, 0]));
  return {
    direction,
    lit: (1 - dot(toSun, fromCentre)) / 2,
    litSide: ofLength1(mix(1, toSun, -dot(toSun, direction), direction)),
  };
}

const ofLength1 = (vector: Vector): Vector => mix(1 / Math.hypot(...vector), vector, 0, vector);
