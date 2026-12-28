// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Scene objects for the car's smoke, fire and explosion (owner 2026-12-15). Two draw calls:
 * one points cloud for every flash, flame and smoke puff, and one instanced mesh for the debris.
 * The particle and debris rules live in the tested modules next to this file.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Points,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";
import { DIM_SMOKE, smokeUniforms } from "../look/unlit";
import { stepDebris, type Debris, type GroundHeight } from "./debris";
import {
  DEBRIS_COUNT,
  damageRates,
  debrisBurst,
  emissionCount,
  explosionBurst,
  dustParticle,
  fireParticle,
  smokeParticle,
} from "./explosion";
import {
  createParticlePool,
  emitParticle,
  stepParticles,
  writeParticles,
  type Particle,
  type ParticlePool,
} from "./particles";
import { createRandom } from "./random";
import { cameraShake, crashShake } from "./shake";

/** Most particles alive at once; the oldest goes first when the pool is full. */
export const PARTICLE_CAPACITY = 600;

/** Where the damaged engine smokes, and how damaged it is. */
export interface SmokeSource {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Percent, 0 to 100. */
  readonly health: number;
  readonly wreck: boolean;
}

export interface CarEffects {
  readonly group: Group;
  readonly particleCount: number;
  /** Live particles that glow (flash and flames). */
  readonly glowCount: number;
  /** The debris lands on the ground; without one it lands at the height of the blast. */
  explode(origin: { x: number; y: number; z: number }, groundAt?: GroundHeight): void;
  /** Ages the particles and the debris; emits smoke and fire from the source, if any. */
  update(dt: number, source: SmokeSource | undefined): void;
  /** The camera offset of the explosion shake and the crash shake now. */
  shake(): { x: number; y: number; z: number };
  /** REQ-039: starts a short crash shake of a strength 0..1 (crashStrength); 0 does nothing. */
  bump(strength: number): void;
  /** REQ-041: a puff of `count` dust particles where a fallen post hits the ground. */
  dust(origin: { x: number; y: number; z: number }, count: number): void;
  /** REQ-066: one more particle, such as a puff of tyre smoke; the next update draws it. */
  puff(particle: Particle): void;
  /** Removes every particle and the debris (the new car is clean). */
  clear(): void;
  /** Pixel height of the drawing buffer and the vertical field of view in degrees. */
  setViewport(height: number, fov: number): void;
  /** Point size scale: pixels per metre at 1 m from the camera (see setViewport). */
  readonly pointScale: number;
}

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

// A soft round puff; the tint is premultiplied, so glow (alpha 0) adds light.
const fragmentShader = `
varying vec4 vTint;
void main() {
  float edge = 1.0 - smoothstep(0.2, 0.5, length(gl_PointCoord - vec2(0.5)));
  gl_FragColor = vTint * edge;
}`;

function createPoints(scale: { value: number }): Points {
  const geometry = new BufferGeometry();
  const attribute = (size: number) =>
    new BufferAttribute(new Float32Array(PARTICLE_CAPACITY * size), size).setUsage(
      DynamicDrawUsage,
    );
  geometry.setAttribute("position", attribute(3));
  geometry.setAttribute("tint", attribute(4));
  geometry.setAttribute("size", attribute(1));
  geometry.setDrawRange(0, 0);
  const material = new ShaderMaterial({
    uniforms: { scale, ...smokeUniforms },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  const points = new Points(geometry, material);
  points.name = "car-effects-particles";
  // The particles move in world space; the bounding sphere of the buffer is never right.
  points.frustumCulled = false;
  return points;
}

function createDebrisMesh(): InstancedMesh {
  const mesh = new InstancedMesh(
    new BoxGeometry(0.45, 0.12, 0.3),
    new MeshStandardMaterial({ color: 0x1a1614, roughness: 0.9 }),
    DEBRIS_COUNT,
  );
  mesh.name = "car-effects-debris";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}

export function createCarEffects(seed = 1): CarEffects {
  const random = createRandom(seed);
  const pool: ParticlePool = createParticlePool(PARTICLE_CAPACITY);
  /** Pixels per metre at 1 m from the camera. */
  const scale = { value: 1 };
  const points = createPoints(scale);
  const debrisMesh = createDebrisMesh();
  const group = new Group();
  group.name = "car-effects";
  group.add(points, debrisMesh);

  let pieces: Debris[] = [];
  /** The ground under the pieces, from the explosion that made them. */
  let ground: GroundHeight | undefined;
  let blastAge = Infinity;
  let crashAge = Infinity;
  let crashPower = 0;
  let smokeCarry = 0;
  let fireCarry = 0;
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const axis = new Vector3(1, 0.4, 0.2).normalize();
  const one = new Vector3(1, 1, 1);
  const place = new Vector3();

  /** Particles and pieces of the last upload. */
  let drawn = 0;

  function upload() {
    const geometry = points.geometry;
    // Nothing to draw, and nothing was drawn: the graphics card has all it needs (REQ-073).
    const parts = pool.live.length + pieces.length;
    if (parts + drawn === 0) return;
    drawn = parts;
    const count = writeParticles(
      pool,
      geometry.getAttribute("position").array as Float32Array,
      geometry.getAttribute("tint").array as Float32Array,
      geometry.getAttribute("size").array as Float32Array,
    );
    geometry.setDrawRange(0, count);
    for (const name of ["position", "tint", "size"]) {
      (geometry.getAttribute(name) as BufferAttribute).needsUpdate = true;
    }
    pieces.forEach((piece, index) => {
      turn.setFromAxisAngle(axis, piece.angle);
      matrix.compose(place.set(piece.x, piece.y, piece.z), turn, one);
      debrisMesh.setMatrixAt(index, matrix);
    });
    debrisMesh.count = pieces.length;
    debrisMesh.instanceMatrix.needsUpdate = true;
  }

  function emit(source: SmokeSource, dt: number) {
    const rates = damageRates(source.health, source.wreck);
    const smoke = emissionCount(rates.smoke, dt, smokeCarry);
    const fire = emissionCount(rates.fire, dt, fireCarry);
    smokeCarry = smoke.carry;
    fireCarry = fire.carry;
    for (let index = 0; index < smoke.count; index++) {
      emitParticle(pool, smokeParticle(source, random, source.health < 30 || source.wreck));
    }
    for (let index = 0; index < fire.count; index++) {
      emitParticle(pool, fireParticle(source, random));
    }
  }

  return {
    group,
    get particleCount() {
      return pool.live.length;
    },
    get pointScale() {
      return scale.value;
    },
    get glowCount() {
      return pool.live.filter(({ glow }) => glow).length;
    },
    explode(origin, groundAt = () => origin.y) {
      ground = groundAt;
      for (const particle of explosionBurst(origin, random)) emitParticle(pool, particle);
      pieces = debrisBurst(origin, random);
      blastAge = 0;
      upload();
    },
    update(dt, source) {
      stepParticles(pool, dt);
      pieces = pieces.map((piece) => stepDebris(piece, dt, ground as GroundHeight));
      blastAge += dt;
      crashAge += dt;
      if (source) emit(source, dt);
      upload();
    },
    dust(origin, count) {
      for (let index = 0; index < count; index++) emitParticle(pool, dustParticle(origin, random));
      upload();
    },
    puff: (particle) => emitParticle(pool, particle),
    shake() {
      const blast = cameraShake(blastAge, 1);
      const crash = crashShake(crashAge, crashPower);
      return { x: blast.x + crash.x, y: blast.y + crash.y, z: blast.z + crash.z };
    },
    bump(strength) {
      if (strength <= 0) return;
      crashAge = 0;
      crashPower = strength;
    },
    clear() {
      pool.live = [];
      pieces = [];
      blastAge = Infinity;
      crashAge = Infinity;
      smokeCarry = 0;
      fireCarry = 0;
      upload();
    },
    setViewport(height, fov) {
      scale.value = height / (2 * Math.tan((fov * Math.PI) / 360));
    },
  };
}
