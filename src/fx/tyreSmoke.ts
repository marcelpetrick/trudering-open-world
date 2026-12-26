// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-066: one puff behind a sliding tyre: white smoke on the street, brown dust elsewhere. */
import type { Particle } from "./particles";
import { between, type Random } from "./random";

export function tyreSmoke(
  at: { readonly x: number; readonly y: number; readonly z: number },
  velocity: readonly [x: number, z: number],
  soft: boolean,
  random: Random,
): Particle {
  const tone = soft ? between(random, 0.4, 0.5) : between(random, 0.72, 0.86);
  // The puff is dragged along behind the tyre and then stands in the air.
  const keep = between(random, 0.15, 0.35);
  return {
    x: at.x + between(random, -0.15, 0.15),
    y: at.y + 0.1,
    floor: at.y,
    z: at.z + between(random, -0.15, 0.15),
    vx: velocity[0] * keep,
    vy: between(random, 0.2, 0.6),
    vz: velocity[1] * keep,
    age: 0,
    life: between(random, 0.9, soft ? 1.4 : 2),
    size0: between(random, 0.3, 0.5),
    size1: soft ? between(random, 1, 1.5) : between(random, 1.8, 2.8),
    r: tone,
    g: tone * (soft ? 0.86 : 1),
    b: tone * (soft ? 0.66 : 1),
    alpha0: soft ? 0.3 : 0.26,
    alpha1: 0,
    glow: false,
    rise: soft ? 0.1 : 0.4,
    drag: 1.8,
  };
}
