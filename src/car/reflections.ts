// SPDX-License-Identifier: GPL-3.0-or-later
import {
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  RGBAFormat,
} from "three";
import { light } from "../look/light";

const WIDTH = 128;
const HEIGHT = 64;
type Rgb = readonly [number, number, number];

/**
 * Linear RGB of what a car in a street mirrors, from the zenith down to the middle of the road. The
 * sky is far brighter than the houses, as outside: that line is what makes lacquer look like it.
 */
const HORIZON: Rgb = [1.5, 1.56, 1.62];
const ZENITH: Rgb = [0.07, 0.19, 0.5];
const CLOUD: Rgb = [1.2, 1.22, 1.26];
const ROOF: Rgb = [0.3, 0.13, 0.08];
const WALL: Rgb = [0.5, 0.46, 0.4];
const TREE: Rgb = [0.09, 0.15, 0.05];
const PAVEMENT: Rgb = [0.36, 0.34, 0.31];
const ROAD: Rgb = [0.09, 0.09, 0.095];
/** So many houses stand round the car, each on this share of its plot; trees stand between them. */
const HOUSES = 9;
const BUILT = 0.7;
/**
 * How much the clear coat of every vehicle mirrors when one looks straight at it. Real lacquer has
 * 0.04; three times as much shows the street in the paint and not only at its edges.
 */
export const COAT = 0.12;
/** The disc of the sun: the cosine of its half angle and its linear brightness by day. */
const SUN = { cosine: 0.985, brightness: 9 };

const blend = (from: Rgb, to: Rgb, share: number): Rgb => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
  from[2] + (to[2] - from[2]) * share,
];
const smooth = (from: number, to: number, at: number) => {
  const t = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The street without the glare of the sun; `facing` is 1 for a wall that the sun shines on. */
function street(elevation: number, azimuth: number, facing: number): Rgb {
  if (elevation < 0) return blend(PAVEMENT, ROAD, smooth(0.08, 0.2, -elevation));
  const plot = (azimuth / (2 * Math.PI)) * HOUSES;
  const number = Math.floor(plot) % HOUSES;
  // From -1 to 1 across the house, or across the gap with the tree.
  const along = plot - Math.floor(plot);
  const built = along < BUILT;
  const across = built ? (2 * along) / BUILT - 1 : (2 * (along - BUILT)) / (1 - BUILT) - 1;
  const eaves = 0.14 + 0.03 * ((number * 5) % 3);
  const top = built
    ? eaves + 0.1 * (1 - Math.abs(across))
    : 0.12 + 0.17 * Math.sqrt(1 - across ** 2);
  if (elevation < top) {
    if (!built) return blend(TREE, ROAD, 0.5 * (1 - elevation / top));
    return blend([0, 0, 0], elevation < eaves ? WALL : ROOF, 0.4 + 0.6 * smooth(-0.4, 0.8, facing));
  }
  const cloud =
    Math.sin(3 * azimuth + 1) + Math.sin(5 * azimuth + 7 * elevation) + Math.sin(11 * elevation);
  return blend(blend(HORIZON, ZENITH, elevation ** 0.4), CLOUD, 0.6 * smooth(0.7, 1.9, cloud));
}

/** The colour of the street and the sky along a direction with this elevation sine and azimuth. */
export function skyColor(elevation: number, azimuth: number): Rgb {
  const { now } = light;
  const { x, y, z } = now.toSun;
  // The azimuth counts from the west, so the way east is its minus cosine (three.js, equirectUv).
  const across = -(x * Math.cos(azimuth) + z * Math.sin(azimuth));
  const flat = across * Math.sqrt(1 - elevation ** 2);
  const cosine = (flat + y * elevation) / Math.hypot(x, y, z);
  const brightness = SUN.brightness * now.sun;
  const glow = cosine > SUN.cosine ? brightness * ((cosine - SUN.cosine) / (1 - SUN.cosine)) : 0;
  const [red, green, blue] = street(elevation, azimuth, -across / Math.hypot(x, z));
  return [red * now.sky + glow, green * now.sky + glow * 0.95, blue * now.sky + glow * 0.85];
}

const ONE = DataUtils.toHalfFloat(1);
function paint(data: Uint16Array): void {
  let at = 0;
  for (let row = 0; row < HEIGHT; row++) {
    const elevation = Math.sin(((row + 0.5) / HEIGHT - 0.5) * Math.PI);
    // The road is the same on all sides: one pixel is enough for its row.
    const own = elevation < 0 ? 1 : WIDTH;
    for (let column = 0; column < own; column++) {
      const azimuth = ((column + 0.5) / WIDTH) * 2 * Math.PI;
      for (const value of skyColor(elevation, azimuth)) data[at++] = DataUtils.toHalfFloat(value);
      data[at++] = ONE;
    }
    for (const end = 4 * WIDTH * (row + 1); at < end; at++) data[at] = data[at - 4] as number;
  }
}

let map: DataTexture | undefined;

/** Paints the sky of the reflections again after a change of the light (REQ-079). */
export function repaintReflections(): void {
  if (!map) return;
  paint(map.image.data as Uint16Array);
  // three.js keeps the map that it filtered from this one until this one goes; then it makes both anew.
  map.dispose();
  map.needsUpdate = true;
}

/**
 * A small equirectangular picture of a street under the sky, for reflections on paint, glass and
 * chrome (REQ-079). The cars mirror it in place of the real street, which would need more passes.
 * Three.js turns it into a filtered cube map on the first render (42 draw calls), so that all cars
 * share one (REQ-077).
 */
export function createReflectionMap(): DataTexture {
  if (map) return map;
  const data = new Uint16Array(WIDTH * HEIGHT * 4);
  paint(data);
  const texture = new DataTexture(data, WIDTH, HEIGHT, RGBAFormat, HalfFloatType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.colorSpace = LinearSRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  map = texture;
  return map;
}
