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

const WIDTH = 64;
const HEIGHT = 32;
type Rgb = readonly [number, number, number];

/** Linear RGB of the horizon, the zenith, the lit ground and the dark ground. */
const HORIZON: Rgb = [0.75, 0.8, 0.86];
const ZENITH: Rgb = [0.1, 0.25, 0.6];
const GROUND: Rgb = [0.22, 0.21, 0.19];
const FLOOR: Rgb = [0.05, 0.05, 0.05];
/** The sun: elevation sin, azimuth in radians and its linear brightness. */
const SUN = { elevation: Math.sin(0.9), azimuth: 2.2, cosine: 0.985, brightness: 9 };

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
  const cosine =
    Math.sqrt(1 - elevation ** 2) *
      Math.sqrt(1 - SUN.elevation ** 2) *
      Math.cos(azimuth - SUN.azimuth) +
    elevation * SUN.elevation;
  const glow =
    cosine > SUN.cosine ? SUN.brightness * ((cosine - SUN.cosine) / (1 - SUN.cosine)) : 0;
  return [base[0] + glow, base[1] + glow * 0.95, base[2] + glow * 0.85];
}

let map: DataTexture | undefined;

/**
 * A small equirectangular sky for reflections on paint, glass and chrome: the scene has no
 * environment of its own. Three.js turns it into a filtered cube map on the first render
 * (42 draw calls), so that all cars share one (REQ-077).
 */
export function createReflectionMap(): DataTexture {
  if (map) return map;
  const data = new Uint16Array(WIDTH * HEIGHT * 4);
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
  const texture = new DataTexture(data, WIDTH, HEIGHT, RGBAFormat, HalfFloatType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.colorSpace = LinearSRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  map = texture;
  return map;
}
