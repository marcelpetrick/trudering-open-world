// SPDX-License-Identifier: GPL-3.0-or-later
// Owner 2026-12-15: smoke below 50 %, fire below 20 %, and at 0 % an explosion with a flash,
// a fireball, a smoke column and debris.
import { describe, expect, test } from "vitest";
import {
  DEBRIS_COUNT,
  damageRates,
  debrisBurst,
  dustParticle,
  emissionCount,
  explosionBurst,
  fireParticle,
  smokeParticle,
} from "../../../src/fx/explosion";
import { createRandom } from "../../../src/fx/random";

const origin = { x: 10, y: 2, z: -5 };

describe("explosion", () => {
  test("one bright short flash, a glowing fireball and a rising smoke column", () => {
    const particles = explosionBurst(origin, createRandom(7));
    const flashes = particles.filter(({ size0 }) => size0 >= 8);
    expect(flashes).toHaveLength(1);
    expect(flashes[0]).toMatchObject({ glow: true, life: 0.18, x: 10, y: 3, z: -5 });
    const fire = particles.filter(({ glow, size0 }) => glow && size0 < 8);
    const smoke = particles.filter(({ glow }) => !glow);
    expect(fire).toHaveLength(48);
    expect(smoke).toHaveLength(40);
    for (const particle of particles) {
      expect(Math.hypot(particle.x - origin.x, particle.z - origin.z)).toBeLessThanOrEqual(1.5);
      expect(particle.age).toBe(0);
    }
    for (const { rise, life, r, g, b } of smoke) {
      expect(rise).toBeGreaterThan(0);
      expect(life).toBeGreaterThanOrEqual(4);
      expect(Math.max(r, g, b)).toBeLessThan(0.3);
    }
    for (const { life, r, b } of fire) {
      expect(life).toBeLessThanOrEqual(1.4);
      expect(r).toBeGreaterThan(b);
    }
    // The same seed gives the same burst.
    expect(explosionBurst(origin, createRandom(7))).toEqual(particles);
  });

  test("debris parts fly up and out from the car", () => {
    const pieces = debrisBurst(origin, createRandom(3));
    expect(pieces).toHaveLength(DEBRIS_COUNT);
    expect(DEBRIS_COUNT).toBe(14);
    for (const piece of pieces) {
      expect(piece.vy).toBeGreaterThanOrEqual(4);
      expect(Math.hypot(piece.vx, piece.vz)).toBeGreaterThanOrEqual(2);
      expect(piece.y).toBe(origin.y + 0.6);
      expect([piece.x, piece.z]).toEqual([origin.x, origin.z]);
    }
  });
});

describe("damage smoke and fire", () => {
  test("starts light smoke below 60 percent, dark smoke below 30, and flames below 15", () => {
    expect(damageRates(100, false)).toEqual({ smoke: 0, fire: 0 });
    expect(damageRates(60, false)).toEqual({ smoke: 0, fire: 0 });
    expect(damageRates(59, false)).toEqual({ smoke: 14.55, fire: 0 });
    expect(damageRates(30, false)).toEqual({ smoke: 30.5, fire: 0 });
    expect(damageRates(29, false)).toEqual({ smoke: 43.8, fire: 0 });
    expect(damageRates(15, false)).toEqual({ smoke: 55, fire: 0 });
    expect(damageRates(14, false)).toEqual({ smoke: 55.8, fire: 15.6 });
    expect(damageRates(0, true)).toEqual({ smoke: 24, fire: 16 });
    const gray = smokeParticle(origin, createRandom(1), false);
    const black = smokeParticle(origin, createRandom(1), true);
    expect(gray.r).toBeGreaterThan(0.35);
    expect(black.r).toBeLessThan(0.2);
    expect(black.alpha0).toBeGreaterThan(gray.alpha0);
  });

  test("whole particles per frame, the rest carried to the next frame", () => {
    expect(emissionCount(10, 0.25, 0)).toEqual({ count: 2, carry: 0.5 });
    expect(emissionCount(10, 0.05, 0.5)).toEqual({ count: 1, carry: 0 });
    expect(emissionCount(0, 1, 0.7)).toEqual({ count: 0, carry: 0 });
  });

  test("smoke drifts up dark and grows; fire is a small short glow", () => {
    const random = createRandom(1);
    const puff = smokeParticle(origin, random);
    expect(puff).toMatchObject({ glow: false, age: 0 });
    expect(puff.rise).toBeGreaterThan(0);
    expect(puff.size1).toBeGreaterThan(puff.size0);
    const flame = fireParticle(origin, random);
    expect(flame).toMatchObject({ glow: true, age: 0 });
    expect(flame.life).toBeLessThan(0.8);
    expect(flame.size0).toBeLessThan(1.2);
  });
});

test("REQ-041 dust from a fallen post is a soft grey-brown puff that spreads and fades", () => {
  const random = createRandom(9);
  for (let i = 0; i < 100; i++) {
    const dust = dustParticle({ x: 1, y: 0, z: 2 }, random);
    expect(Math.hypot(dust.x - 1, dust.z - 2)).toBeLessThanOrEqual(0.3);
    expect(dust.y).toBeGreaterThanOrEqual(0.05);
    expect(dust.y).toBeLessThan(0.25);
    expect(dust).toMatchObject({ glow: false, alpha1: 0, age: 0 });
    expect(dust.alpha0).toBeGreaterThan(0.25);
    expect(dust.size1).toBeGreaterThan(dust.size0);
    expect(dust.r).toBeGreaterThan(dust.b);
    expect(dust.life).toBeGreaterThanOrEqual(1);
    expect(dust.life).toBeLessThan(1.8);
  }
});
