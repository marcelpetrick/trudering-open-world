// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: steam from the engine of a car that was hit hard on its front. One points cloud for all
 * cars (one draw call while it steams), by the particle rules of src/fx/particles.ts.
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
  Vector2,
  type Object3D,
} from "three";
import { createParticlePool, emitParticle, stepParticles, writeParticles } from "../fx/particles";
import { fromBodyFrame, type Body } from "../cars/flight";
import { DIM_SMOKE, smokeUniforms } from "../look/unlit";
import { createRng } from "../rng";

/** At most so many puffs, and puffs per second of an engine at full steam. */
export const MOST_PUFFS = 180;
const RATE = 22;
/** Below this share an engine does not steam. */
const LEAST = 0.1;

const VERTEX = `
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
}
`;
const FRAGMENT = `
varying vec4 vTint;
void main() {
  gl_FragColor = vTint * (1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - vec2(0.5))));
}
`;

/** A car, and how much its engine steams (0 to 1). */
export interface Steaming {
  readonly body: Body;
  readonly steam: number;
}

export function createSteam(parent: Object3D) {
  const { next: random } = createRng(39);
  const pool = createParticlePool(MOST_PUFFS);
  const geometry = new BufferGeometry();
  const buffer = (name: string, size: number) => {
    const attribute = new BufferAttribute(new Float32Array(MOST_PUFFS * size), size);
    geometry.setAttribute(name, attribute.setUsage(DynamicDrawUsage));
    return attribute;
  };
  const [position, tint, size] = [buffer("position", 3), buffer("tint", 4), buffer("size", 1)];
  /** Pixels per metre at 1 m from the camera. */
  const scale = { value: 1 };
  const material = new ShaderMaterial({
    ...{ uniforms: { scale, ...smokeUniforms }, vertexShader: VERTEX, fragmentShader: FRAGMENT },
    ...{ transparent: true, depthWrite: false, blending: CustomBlending },
    ...{ blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor },
  });
  const points = new Points(geometry, material);
  points.name = "NPC steam";
  points.visible = false;
  points.frustumCulled = false;
  const pixels = new Vector2();
  points.onBeforeRender = (renderer, _scene, camera) => {
    const { fov } = camera as unknown as { readonly fov: number };
    scale.value = renderer.getDrawingBufferSize(pixels).y / (2 * Math.tan((fov * Math.PI) / 360));
  };
  parent.add(points);
  /** The part of a puff that is still to come. */
  let due = 0;

  function puff({ body, steam }: Steaming) {
    const across = (random() - 0.5) * body.halfWidth;
    const [x, y, z] = fromBodyFrame(body, across, 0.15, body.halfLength - 0.5 - 0.4 * random());
    const grey = 0.72 + 0.2 * random();
    emitParticle(pool, {
      ...{ x, y, z, age: 0, life: 1.8 + 1.4 * random(), glow: false, rise: 0.5, drag: 0.7 },
      ...{ vx: (random() - 0.5) * 0.5, vy: 0.9 + 0.7 * random(), vz: (random() - 0.5) * 0.5 },
      ...{ size0: 0.25, size1: 1.3 + 0.7 * steam, r: grey, g: grey, b: grey },
      ...{ alpha0: 0.12 + 0.26 * steam, alpha1: 0 },
    });
  }

  return {
    points,
    get count() {
      return pool.live.length;
    },
    step(seconds: number, cars: readonly Steaming[]) {
      const hot = cars.filter(({ steam }) => steam >= LEAST);
      if (hot.length === 0 && pool.live.length === 0) return;
      stepParticles(pool, seconds);
      for (const car of hot) {
        due += RATE * car.steam * seconds;
        for (; due >= 1; due--) puff(car);
      }
      const count = writeParticles(
        pool,
        position.array as Float32Array,
        tint.array as Float32Array,
        size.array as Float32Array,
      );
      geometry.setDrawRange(0, count);
      for (const attribute of [position, tint, size]) attribute.needsUpdate = true;
      points.visible = count > 0;
    },
  };
}
