// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: steam from the engine of a car that was hit hard on its front. One points cloud for all
 * cars (one draw call while it steams), by the particle rules of src/fx/particles.ts.
 */
import { Vector4, type Object3D } from "three";
import { createParticlePool, emitParticle, stepParticles } from "../fx/particles";
import { createParticlePoints, pixelsPerMetre } from "../fx/points";
import { fromBodyFrame, type Body } from "../cars/flight";
import { createRng } from "../rng";

/** At most so many puffs, and puffs per second of an engine at full steam. */
export const MOST_PUFFS = 180;
const RATE = 22;
/** Below this share an engine does not steam. */
const LEAST = 0.1;

/** A car, and how much its engine steams (0 to 1). */
export interface Steaming {
  readonly body: Body;
  readonly steam: number;
}

export function createSteam(parent: Object3D) {
  const { next: random } = createRng(39);
  const pool = createParticlePool(MOST_PUFFS);
  const scale = { value: 1 };
  const { points, upload } = createParticlePoints("NPC steam", pool, scale, 0.1);
  points.visible = false;
  const box = new Vector4();
  points.onBeforeRender = (renderer, _scene, camera) => {
    const { fov } = camera as unknown as { readonly fov: number };
    // REQ-104: the field of view is that of the view, so the height is that of its part of the canvas.
    scale.value = pixelsPerMetre(renderer.getCurrentViewport(box).w, fov);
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
      points.visible = upload() > 0;
    },
  };
}
