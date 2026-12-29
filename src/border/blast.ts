// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-102: the bang at the red line as particles: a flash, and a ring of dust that shoots out. Pure. */
import type { Particle } from "../fx/particles";
import type { Random } from "../fx/random";
import type { Start } from "./arc";

const PUFFS = 28;
const SPARKS = 14;

const STILL = { vx: 0, vy: 0, vz: 0, age: 0, rise: 0, drag: 0 };

/** `reach` is half the length of what flies (m): a bus makes a larger cloud than a person. */
export function blast({ x, y, z }: Start, reach: number, random: Random): Particle[] {
  const size = Math.min(2, 0.7 + reach / 4);
  const flash: Particle = {
    ...{ ...STILL, x, y: y + 0.8, z, life: 0.3, size0: 6 * size, size1: 10 * size },
    ...{ r: 1, g: 0.86, b: 0.6, alpha0: 1, alpha1: 0, glow: true },
  };
  const ring = (count: number, make: (outX: number, outZ: number) => Particle) =>
    Array.from({ length: count }, (_, i) => {
      const angle = (2 * Math.PI * (i + random())) / count;
      return make(Math.sin(angle), Math.cos(angle));
    });
  const dust = ring(PUFFS, (outX, outZ) => {
    const pace = 4 + 6 * random();
    const tone = 0.5 + 0.14 * random();
    return {
      ...{ x: x + outX * reach * 0.6, y: y + 0.4, z: z + outZ * reach * 0.6, floor: y },
      ...{ vx: outX * pace, vy: 0.6 + 2.4 * random(), vz: outZ * pace },
      ...{ age: 0, life: 1.4 + 1.2 * random(), size0: 0.9 * size, size1: (3 + random()) * size },
      ...{ r: tone, g: tone * 0.9, b: tone * 0.76, alpha0: 0.75, alpha1: 0 },
      ...{ glow: false, rise: 0.2, drag: 2.2 },
    };
  });
  const sparks = ring(SPARKS, (outX, outZ) => {
    const pace = 3 + 5 * random();
    return {
      ...{ x, y: y + 0.6, z, vx: outX * pace, vy: 5 + 6 * random(), vz: outZ * pace },
      ...{ age: 0, life: 0.4 + 0.4 * random(), size0: 0.7 * size, size1: 0.2 },
      ...{ r: 1, g: 0.5 + 0.3 * random(), b: 0.12, alpha0: 1, alpha1: 0 },
      ...{ glow: true, rise: -9, drag: 0.6 },
    };
  });
  return [flash, ...dust, ...sparks];
}
