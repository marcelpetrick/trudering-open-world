// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The points cloud that draws the particles of particles.ts in one draw call: the smoke and the
 * fire of the player's car (index.ts) and the steam of the other cars (src/npc/steam.ts).
 */
import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DynamicDrawUsage,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Points,
  ShaderMaterial,
} from "three";
import { DIM_SMOKE, smokeUniforms } from "../look/unlit";
import { writeParticles, type ParticlePool } from "./particles";

const vertexShader = `
attribute vec4 tint;
attribute float size;
uniform float scale;
uniform float unlit;
varying vec4 vTint;
void main() {
  vTint = tint;
  ${DIM_SMOKE}
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * scale / max(0.1, -view.z);
  gl_Position = projectionMatrix * view;
}`;

/** A soft round puff; the tint is premultiplied, so glow (alpha 0) adds light. */
const fragmentShader = (core: number) => `
varying vec4 vTint;
void main() {
  float edge = 1.0 - smoothstep(${core}, 0.5, length(gl_PointCoord - vec2(0.5)));
  gl_FragColor = vTint * edge;
}`;

/** Pixels per metre at 1 m from a camera with `fov` degrees, in a picture of `height` pixels. */
export function pixelsPerMetre(height: number, fov: number): number {
  return height / (2 * Math.tan((fov * Math.PI) / 360));
}

/**
 * The points for the particles of a pool. `core` is the part of a puff that is not faded, as a
 * share of its width (above 0 and below 0.5); `scale` holds the pixels per metre.
 */
export function createParticlePoints(
  name: string,
  pool: ParticlePool,
  scale: { value: number },
  core: number,
) {
  const geometry = new BufferGeometry();
  const buffer = (attributeName: string, size: number) => {
    const array = new Float32Array(pool.capacity * size);
    const attribute = new BufferAttribute(array, size).setUsage(DynamicDrawUsage);
    geometry.setAttribute(attributeName, attribute);
    return { array, attribute };
  };
  const [position, tint, size] = [buffer("position", 3), buffer("tint", 4), buffer("size", 1)];
  geometry.setDrawRange(0, 0);
  const material = new ShaderMaterial({
    uniforms: { scale, ...smokeUniforms },
    vertexShader,
    fragmentShader: fragmentShader(core),
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  const points = new Points(geometry, material);
  points.name = name;
  // The particles move in world space; the bounding sphere of the buffer is never right.
  points.frustumCulled = false;
  return {
    points,
    /** Brings the live particles to the graphics card, and returns how many there are. */
    upload: (): number => {
      const count = writeParticles(pool, position.array, tint.array, size.array);
      geometry.setDrawRange(0, count);
      for (const { attribute } of [position, tint, size]) attribute.needsUpdate = true;
      return count;
    },
  };
}
