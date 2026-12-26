// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, test } from "vitest";
import {
  createParticlePool,
  emitParticle,
  stepParticles,
  writeParticles,
  type Particle,
} from "../../../src/fx/particles";

const smoke: Particle = {
  x: 0,
  y: 1,
  z: 0,
  vx: 1,
  vy: 0,
  vz: -2,
  age: 0,
  life: 2,
  size0: 1,
  size1: 3,
  r: 0.5,
  g: 0.4,
  b: 0.3,
  alpha0: 0.8,
  alpha1: 0,
  glow: false,
  rise: 0,
  drag: 0,
};

describe("particle pool", () => {
  test("moves particles by their velocity, lifts and slows them, and drops them at the end of life", () => {
    const pool = createParticlePool(4);
    emitParticle(pool, smoke);
    emitParticle(pool, { ...smoke, x: 5, rise: 2, drag: 1 });
    stepParticles(pool, 0.5);
    const [plain, lifted] = pool.live;
    expect(plain).toMatchObject({ x: 0.5, y: 1, z: -1, age: 0.5 });
    // Rise is added first, then drag scales the velocity by exp(-drag dt).
    expect(lifted?.vy).toBeCloseTo(1 * Math.exp(-0.5), 12);
    expect(lifted?.vx).toBeCloseTo(Math.exp(-0.5), 12);
    expect(lifted?.y).toBeCloseTo(1 + 0.5 * Math.exp(-0.5), 12);
    stepParticles(pool, 1.5);
    expect(pool.live).toHaveLength(0);
  });

  test("a full pool replaces its oldest particle", () => {
    const pool = createParticlePool(2);
    emitParticle(pool, { ...smoke, x: 1 });
    emitParticle(pool, { ...smoke, x: 2 });
    emitParticle(pool, { ...smoke, x: 3 });
    expect(pool.live.map(({ x }) => x)).toEqual([2, 3]);
  });

  test("a puff with a floor stands on it with its lower edge and grows upwards (REQ-079)", () => {
    const pool = createParticlePool(4);
    emitParticle(pool, { ...smoke, y: 0.1, floor: 0 });
    emitParticle(pool, { ...smoke, y: 0.1, floor: 0, age: 1 });
    emitParticle(pool, { ...smoke, y: 5, floor: 0, age: 1 });
    emitParticle(pool, { ...smoke, y: 0.1, age: 1 });
    const position = new Float32Array(12);
    writeParticles(pool, position, new Float32Array(16), new Float32Array(4));
    const heights = [1, 4, 7, 10].map((index) => Number(position[index]?.toFixed(6)));
    // Diameters 1 and 2 m on the floor, one that has risen, and one without a floor.
    expect(heights).toEqual([0.5, 1, 5, 0.1]);
  });

  test("writes positions, sizes and premultiplied colours; glowing particles add light", () => {
    const pool = createParticlePool(4);
    emitParticle(pool, { ...smoke, age: 1 });
    emitParticle(pool, { ...smoke, glow: true, r: 1, g: 0.5, b: 0, alpha0: 1, alpha1: 1 });
    const position = new Float32Array(12);
    const tint = new Float32Array(16);
    const size = new Float32Array(4);
    expect(writeParticles(pool, position, tint, size)).toBe(2);
    expect([...position.slice(0, 6)]).toEqual([0, 1, 0, 0, 1, 0]);
    expect([...size.slice(0, 2)]).toEqual([2, 1]);
    // Half-way: alpha 0.4, colour times alpha. The glow has alpha 0, so it blends additively.
    expect([...tint.slice(0, 4)].map((value) => Number(value.toFixed(6)))).toEqual([
      0.2, 0.16, 0.12, 0.4,
    ]);
    expect([...tint.slice(4, 8)]).toEqual([1, 0.5, 0, 0]);
  });
});
