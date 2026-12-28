// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: the visible sun and the fair-weather clouds of the day. Both sky domes of the day draw them
 * with the same piece of shader. The clouds are one small picture, made once by code; they drift with
 * the time. The light on them is worked out in the picture, so the shader only reads it.
 */
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGFormat,
  RepeatWrapping,
  Vector3,
} from "three";
import { createRng } from "../rng";

/** Round puffs: so many along an edge of the picture, and their share of the thickness. */
const PUFFS = [
  [4, 0.5],
  [9, 0.27],
  [19, 0.15],
  [41, 0.08],
] as const;
/** A cloud shades what lies behind it, seen from the sun: so many steps of this part of the edge. */
const STEPS = 5;
const STEP = 1 / 42;

/** Two bytes for each pixel: how thick the cloud is, and how much light it gets. */
export function cloudPicture(side: number, toSun: { readonly x: number; readonly z: number }) {
  const { next } = createRng(75);
  const pixels = side * side;
  const thick = new Float32Array(pixels);
  // Each puff writes only the pixels that it covers.
  for (const [count, share] of PUFFS) {
    const nearest = new Float32Array(pixels).fill(1);
    const reach = side / count;
    for (let puff = 0; puff < count * count; puff++) {
      const x = ((puff % count) + next()) * reach;
      const y = (Math.floor(puff / count) + next()) * reach;
      for (let row = Math.ceil(y - reach); row <= y + reach; row++) {
        const line = ((row + side) % side) * side;
        for (let column = Math.ceil(x - reach); column <= x + reach; column++) {
          const pixel = line + ((column + side) % side);
          const away = ((column - x) ** 2 + (row - y) ** 2) / reach ** 2;
          if (away < (nearest[pixel] as number)) nearest[pixel] = away;
        }
      }
    }
    for (let pixel = 0; pixel < pixels; pixel++) {
      (thick[pixel] as number) += share * (1 - (nearest[pixel] as number));
    }
  }
  const [least, most] = thick.reduce(([a, b], t) => [Math.min(a, t), Math.max(b, t)], [1, 0]);
  const level = (pixel: number) => ((thick[pixel] as number) - least) / (most - least);
  const way = (STEP * side) / Math.hypot(toSun.x, toSun.z);
  const picture = new Uint8Array(2 * pixels);
  for (let pixel = 0; pixel < pixels; pixel++) {
    const x = pixel % side;
    const y = Math.floor(pixel / side);
    let above = 0;
    for (let step = 1; step <= STEPS; step++) {
      const column = Math.round(x + step * way * toSun.x + side) % side;
      const row = Math.round(y + step * way * toSun.z + side) % side;
      above += Math.max(0, level(row * side + column) - level(pixel) * 0.6);
    }
    picture[2 * pixel] = 255 * level(pixel);
    picture[2 * pixel + 1] = 255 * Math.exp(-1.6 * above);
  }
  return picture;
}

export function cloudTexture(toSun: { readonly x: number; readonly z: number }, side = 256) {
  const texture = new DataTexture(cloudPicture(side, toSun), side, side, RGFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** The disc of the sun, three times as wide as the real one: half its angle (rad). */
const SUN = 3 * 0.00465;

/**
 * Lays the sun with its glow and the clouds over the blue of the sky. `way` is the direction of the
 * view, with length 1. With SKY_FINE the clouds have a second, finer layer.
 */
export const SUN_AND_CLOUDS = `
uniform sampler2D skyClouds;
uniform vec3 skySun;
uniform float skyTime;
vec3 withSunAndClouds( vec3 blue, vec3 way ) {
	float near = max( dot( way, skySun ), 0.0 );
	float glow = 0.1 * pow( near, 20.0 ) + 0.9 * pow( near, 700.0 );
	vec3 sky = blue + vec3( 1.0, 0.86, 0.62 ) * glow;
	vec2 at = way.xz / ( max( way.y, 0.0 ) + 0.12 );
	vec2 cloud = texture2D( skyClouds, at * 0.13 + skyTime * vec2( 0.0012, 0.0004 ) ).rg;
	#ifdef SKY_FINE
	vec2 fine = texture2D( skyClouds, at * 0.51 + skyTime * vec2( 0.0022, 0.0002 ) ).rg;
	cloud = vec2( cloud.r + 0.3 * fine.r - 0.15, mix( cloud.g, fine.g, 0.3 ) );
	#endif
	float cover = smoothstep( 0.66, 0.84, cloud.r ) * smoothstep( 0.02, 0.2, way.y );
	vec3 white = mix( vec3( 0.62, 0.7, 0.82 ), vec3( 2.1, 2.05, 1.95 ), cloud.g ) + 0.5 * glow;
	sky = mix( sky, white, 0.94 * cover );
	float disc = smoothstep( ${Math.cos(SUN * 1.15).toFixed(8)}, ${Math.cos(SUN * 0.9).toFixed(8)}, near );
	return mix( sky, vec3( 9.0, 8.4, 6.8 ), disc * ( 1.0 - 0.5 * cover ) );
}
`;

/** What SUN_AND_CLOUDS reads. */
export const sunAndClouds = (
  toSun: { readonly x: number; readonly y: number; readonly z: number },
  side?: number,
) => ({
  skyClouds: { value: cloudTexture(toSun, side) },
  skySun: { value: new Vector3().copy(toSun).normalize() },
  skyTime: { value: 0 },
});
