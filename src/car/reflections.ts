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

const WIDTH = 64;
const HEIGHT = 32;
type Rgb = readonly [number, number, number];

/** Linear RGB of the horizon, the zenith, the lit ground and the dark ground. */
const HORIZON: Rgb = [0.75, 0.8, 0.86];
const ZENITH: Rgb = [0.1, 0.25, 0.6];
const GROUND: Rgb = [0.22, 0.21, 0.19];
const FLOOR: Rgb = [0.05, 0.05, 0.05];
/** The disc of the sun: the cosine of its half angle and its linear brightness by day. */
const SUN = { cosine: 0.985, brightness: 9 };

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return [0, 1, 2].map(
    (index) => (from[index] as number) * (1 - amount) + (to[index] as number) * amount,
  ) as unknown as Rgb;
}

/** The colour of the sky and ground seen along a direction with the given elevation sine and azimuth. */
export function skyColor(elevation: number, azimuth: number): Rgb {
  const base =
    elevation >= 0
      ? mix(HORIZON, ZENITH, elevation ** 0.6)
      : mix(
          HORIZON.map(
            (value, index) => value * 0.6 + (GROUND[index] as number) * 0.4,
          ) as unknown as Rgb,
          mix(GROUND, FLOOR, -elevation),
          Math.min(1, -elevation * 4),
        );
  const { now } = light;
  const { x, y, z } = now.toSun;
  // The azimuth counts from the west, so the way east is its minus cosine (three.js, equirectUv).
  const across = -(x * Math.cos(azimuth) + z * Math.sin(azimuth)) * Math.sqrt(1 - elevation ** 2);
  const cosine = (across + y * elevation) / Math.hypot(x, y, z);
  const brightness = SUN.brightness * now.sun;
  const glow = cosine > SUN.cosine ? brightness * ((cosine - SUN.cosine) / (1 - SUN.cosine)) : 0;
  const [red, green, blue] = base;
  return [red * now.sky + glow, green * now.sky + glow * 0.95, blue * now.sky + glow * 0.85];
}

function paint(data: Uint16Array): void {
  for (let row = 0; row < HEIGHT; row++) {
    const elevation = Math.sin(((row + 0.5) / HEIGHT - 0.5) * Math.PI);
    for (let column = 0; column < WIDTH; column++) {
      const azimuth = ((column + 0.5) / WIDTH) * 2 * Math.PI;
      const [red, green, blue] = skyColor(elevation, azimuth);
      data.set(
        [red, green, blue, 1].map((value) => DataUtils.toHalfFloat(value)),
        (row * WIDTH + column) * 4,
      );
    }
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
 * A small equirectangular sky for reflections on paint, glass and chrome: the scene has no
 * environment of its own. Three.js turns it into a filtered cube map on the first render
 * (42 draw calls), so that all cars share one (REQ-077).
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
