// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Scene objects for the car's smoke, fire and explosion (owner 2026-12-15). Two draw calls:
 * one points cloud for every flash, flame and smoke puff, and one instanced mesh for the debris.
 * The particle and debris rules live in the tested modules next to this file.
 */
import {
  BoxGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Vector3Like,
} from "three";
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
import { createParticlePool, emitParticle, stepParticles, type Particle } from "./particles";
import { createParticlePoints, pixelsPerMetre } from "./points";
import { createRandom } from "./random";
import { blastShare, cameraShake, crashShake } from "./shake";

/** Most particles alive at once; the oldest goes first when the pool is full. */
export const PARTICLE_CAPACITY = 600;
/** REQ-104: so many pieces lie around at most: those of two vehicles. */
const DEBRIS_MOST = 2 * DEBRIS_COUNT;

/** Where the damaged engine of a vehicle smokes, and how damaged it is. */
export interface SmokeSource {
  /** Whose engine it is: what is left of a puff waits there for the next picture (REQ-104). */
  readonly of: object;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Percent, 0 to 100. */
  readonly health: number;
  readonly wreck: boolean;
}

/** A player, by their number: an object with the same number is the same player (REQ-104). */
export interface Shaken {
  readonly id: number;
}

/** Seconds since the last blast and since the last crash, and where and how strong they were. */
interface Shake {
  blast: number;
  readonly at: Vector3Like;
  crash: number;
  readonly power: number;
}
/** Nothing is left of a puff. */
const NO_CARRY = { smoke: 0, fire: 0 };
const STILL: Shake = { blast: Infinity, at: { x: 0, y: 0, z: 0 }, crash: Infinity, power: 0 };

export interface CarEffects {
  readonly group: Group;
  readonly particleCount: number;
  /** Live particles that glow (flash and flames). */
  readonly glowCount: number;
  /**
   * The debris lands on the ground; without one it lands at the height of the blast. REQ-104: it
   * shakes the picture of the player `whom` in full and that of the others by their distance, or that
   * of everybody without a name. For a vehicle without a driver `whom` is `emptyOf(player)`.
   */
  explode(
    origin: { x: number; y: number; z: number },
    groundAt?: GroundHeight,
    whom?: Shaken,
  ): void;
  /**
   * Once in each picture: ages the particles and the debris, and emits smoke and fire from each source.
   * The first one after an explosion ages nothing, so its flash is seen however long the picture took.
   */
  update(dt: number, ...sources: readonly SmokeSource[]): void;
  /**
   * The camera offset of the explosion shake and the crash shake now, in the view of this player. Seen
   * from `eye` the blasts of the others count too.
   */
  shake(whom?: Shaken, eye?: Pick<Vector3, "distanceTo">): { x: number; y: number; z: number };
  /**
   * REQ-039: starts a short crash shake of a strength 0..1 (crashStrength); 0 does nothing. It is for
   * the player `whom` alone, or for everybody without a name.
   */
  bump(strength: number, whom?: Shaken): void;
  /** REQ-041: a puff of `count` dust particles where a fallen post hits the ground. */
  dust(origin: { x: number; y: number; z: number }, count: number): void;
  /** REQ-066: one more particle, such as a puff of tyre smoke; the next update draws it. */
  puff(particle: Particle): void;
  /** Removes every particle, the debris (the new car is clean) and the shake of `whom` or of all. */
  clear(whom?: Shaken): void;
  /** Pixel height of the drawing buffer and the vertical field of view in degrees. */
  readonly setViewport: (height: number, fov: number) => void;
  /** Point size scale: pixels per metre at 1 m from the camera (see setViewport). */
  readonly pointScale: number;
}

function createDebrisMesh(): InstancedMesh {
  const mesh = new InstancedMesh(
    new BoxGeometry(0.45, 0.12, 0.3),
    new MeshStandardMaterial({ color: 0x1a1614, roughness: 0.9 }),
    DEBRIS_MOST,
  );
  mesh.name = "car-effects-debris";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}

export function createCarEffects(seed = 1): CarEffects {
  const random = createRandom(seed);
  const pool = createParticlePool(PARTICLE_CAPACITY);
  /** Pixels per metre at 1 m from the camera. */
  const scale = { value: 1 };
  const cloud = createParticlePoints("car-effects-particles", pool, scale, 0.2);
  const debrisMesh = createDebrisMesh();
  const group = new Group();
  group.name = "car-effects";
  group.add(cloud.points, debrisMesh);

  let pieces: Debris[] = [];
  /** The ground under the pieces, from the explosion that made them. */
  let ground: GroundHeight | undefined;
  /** What shakes the picture of a player; without a name that of everybody. */
  const shakes = new Map<number | undefined, Shake>();
  const start = (whom: Shaken | undefined, more: Partial<Shake>) => {
    shakes.set(whom?.id, { ...(shakes.get(whom?.id) ?? STILL), ...more });
  };
  /** The rest of a puff of smoke and of fire, for each source. */
  let carries = new WeakMap<object, { readonly smoke: number; readonly fire: number }>();
  /** An explosion that no picture has shown yet. */
  let fresh = false;
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const axis = new Vector3(1, 0.4, 0.2).normalize();
  const one = new Vector3(1, 1, 1);
  const place = new Vector3();

  /** Particles and pieces of the last upload. */
  let drawn = 0;

  function upload() {
    // Nothing to draw, and nothing was drawn: the graphics card has all it needs (REQ-073).
    const parts = pool.live.length + pieces.length;
    if (parts + drawn === 0) return;
    drawn = parts;
    cloud.upload();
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
    const carry = carries.get(source.of) ?? NO_CARRY;
    const smoke = emissionCount(rates.smoke, dt, carry.smoke);
    const fire = emissionCount(rates.fire, dt, carry.fire);
    carries.set(source.of, { smoke: smoke.carry, fire: fire.carry });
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
    explode(origin, groundAt = () => origin.y, whom) {
      ground = groundAt;
      for (const particle of explosionBurst(origin, random)) emitParticle(pool, particle);
      pieces = [...pieces, ...debrisBurst(origin, random)].slice(-DEBRIS_MOST);
      start(whom, { blast: 0, at: { ...origin } });
      fresh = true;
      upload();
    },
    update(seconds, ...sources) {
      const dt = fresh ? 0 : seconds;
      fresh = false;
      stepParticles(pool, dt);
      pieces = pieces.map((piece) => stepDebris(piece, dt, ground as GroundHeight));
      for (const one of shakes.values()) {
        one.blast += dt;
        one.crash += dt;
      }
      for (const source of sources) emit(source, dt);
      upload();
    },
    dust(origin, count) {
      for (let index = 0; index < count; index++) emitParticle(pool, dustParticle(origin, random));
      upload();
    },
    puff: (particle) => emitParticle(pool, particle),
    shake(whom, eye) {
      const sum = { x: 0, y: 0, z: 0 };
      for (const [name, { blast, at, crash, power }] of shakes) {
        const own = name === undefined || name === whom?.id;
        const share = own ? 1 : blastShare(eye?.distanceTo(at) ?? Infinity);
        for (const { x, y, z } of [cameraShake(blast, share), crashShake(crash, own ? power : 0)]) {
          sum.x += x;
          sum.y += y;
          sum.z += z;
        }
      }
      return sum;
    },
    bump(strength, whom) {
      if (strength > 0) start(whom, { crash: 0, power: strength });
    },
    clear(whom) {
      pool.live = [];
      pieces = [];
      if (whom) shakes.delete(whom.id);
      else shakes.clear();
      carries = new WeakMap();
      fresh = false;
      upload();
    },
    setViewport(height, fov) {
      scale.value = pixelsPerMetre(height, fov);
    },
  };
}
