// SPDX-License-Identifier: GPL-3.0-or-later
/** Recipes for the car's smoke, fire and explosion (owner 2026-12-15), as particle data. */
import type { Debris } from "./debris";
import type { Particle } from "./particles";
import { between, type Random } from "./random";

export const DEBRIS_COUNT = 14;
const FIREBALL_COUNT = 48;
const COLUMN_COUNT = 40;

interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A random point on a disc around the origin, at a height above it. */
function around(origin: Point3, random: Random, radius: number, height: number) {
  const angle = between(random, 0, 2 * Math.PI);
  const distance = radius * Math.sqrt(random());
  return {
    x: origin.x + distance * Math.cos(angle),
    y: origin.y + height,
    z: origin.z + distance * Math.sin(angle),
    angle,
  };
}

/** The blast: one flash, a fireball of glowing puffs and the start of a smoke column. */
export function explosionBurst(origin: Point3, random: Random): Particle[] {
  const flash: Particle = {
    x: origin.x,
    y: origin.y + 1,
    z: origin.z,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 0.18,
    size0: 10,
    size1: 14,
    r: 1,
    g: 0.95,
    b: 0.8,
    alpha0: 1,
    alpha1: 0,
    glow: true,
    rise: 0,
    drag: 0,
  };
  const fireball = Array.from({ length: FIREBALL_COUNT }, (): Particle => {
    const { x, y, z, angle } = around(origin, random, 1.2, 0.8);
    const out = between(random, 2, 6);
    return {
      x,
      y,
      z,
      vx: out * Math.cos(angle),
      vy: between(random, 2, 5),
      vz: out * Math.sin(angle),
      age: 0,
      life: between(random, 0.6, 1.4),
      size0: between(random, 1.5, 3),
      size1: between(random, 3, 5),
      r: 1,
      g: between(random, 0.45, 0.7),
      b: 0.1,
      alpha0: 1,
      alpha1: 0,
      glow: true,
      rise: 1,
      drag: 1.5,
    };
  });
  const column = Array.from({ length: COLUMN_COUNT }, (): Particle => {
    const { x, y, z, angle } = around(origin, random, 1, 1);
    const grey = between(random, 0.08, 0.18);
    return {
      x,
      y,
      z,
      vx: 0.5 * Math.cos(angle),
      vy: between(random, 1, 3),
      vz: 0.5 * Math.sin(angle),
      age: 0,
      life: between(random, 4, 7),
      size0: between(random, 1.5, 2.5),
      size1: between(random, 6, 9),
      r: grey,
      g: grey,
      b: grey,
      alpha0: 0.85,
      alpha1: 0,
      glow: false,
      rise: 1.5,
      drag: 0.6,
    };
  });
  return [flash, ...fireball, ...column];
}

/** Parts thrown up and out from the blast; each lands on the ground where it comes down. */
export function debrisBurst(origin: Point3, random: Random): Debris[] {
  return Array.from({ length: DEBRIS_COUNT }, () => {
    const angle = between(random, 0, 2 * Math.PI);
    const out = between(random, 2, 7);
    return {
      x: origin.x,
      y: origin.y + 0.6,
      z: origin.z,
      vx: out * Math.cos(angle),
      vy: between(random, 4, 9),
      vz: out * Math.sin(angle),
      spin: between(random, -10, 10),
      angle: 0,
    };
  });
}

/** The car smokes below this health (%) and burns below the other one (REQ-036). */
export const SMOKE_BELOW = 60;
export const FIRE_BELOW = 15;

/** Smoke and fire puffs per second from the engine bay. */
export function damageRates(health: number, wreck: boolean): { smoke: number; fire: number } {
  if (wreck) return { smoke: 24, fire: 16 };
  return {
    smoke:
      health < 30
        ? 43 + 0.8 * (30 - health)
        : health < SMOKE_BELOW
          ? 14 + 0.55 * (SMOKE_BELOW - health)
          : 0,
    fire: health < FIRE_BELOW ? 15 + 0.6 * (FIRE_BELOW - health) : 0,
  };
}

/** Whole puffs for a frame at a rate; the fraction is carried to the next frame. */
export function emissionCount(
  rate: number,
  dt: number,
  carry: number,
): { count: number; carry: number } {
  if (rate <= 0) return { count: 0, carry: 0 };
  const total = rate * dt + carry;
  const count = Math.floor(total);
  return { count, carry: total - count };
}

/** One dark puff from a damaged engine: it rises, grows and fades. */
export function smokeParticle(origin: Point3, random: Random, dark = true): Particle {
  const { x, y, z } = around(origin, random, 0.2, 0);
  const grey = dark ? between(random, 0.085, 0.18) : between(random, 0.38, 0.61);
  return {
    x,
    y,
    z,
    vx: between(random, -0.3, 0.3),
    vy: between(random, 1, 2),
    vz: between(random, -0.3, 0.3),
    age: 0,
    life: between(random, 2.5, 4),
    size0: between(random, 0.5, 0.8),
    size1: dark ? between(random, 2.6, 3.7) : between(random, 1.65, 2.8),
    r: grey,
    g: grey,
    b: grey,
    alpha0: dark ? 0.57 : 0.29,
    alpha1: 0,
    glow: false,
    rise: 1,
    drag: 0.5,
  };
}

/** REQ-041: dust kicked up where a fallen post hits the ground; it spreads low and fades. */
export function dustParticle(origin: Point3, random: Random): Particle {
  const { x, y, z, angle } = around(origin, random, 0.3, between(random, 0.05, 0.25));
  const out = between(random, 0.4, 1.4);
  const tone = between(random, 0.42, 0.55);
  return {
    x,
    y,
    z,
    vx: Math.cos(angle) * out,
    vy: between(random, 0.2, 0.7),
    vz: Math.sin(angle) * out,
    age: 0,
    life: between(random, 1, 1.8),
    size0: between(random, 0.25, 0.45),
    size1: between(random, 1.2, 2),
    r: tone,
    g: tone * 0.9,
    b: tone * 0.76,
    alpha0: between(random, 0.3, 0.42),
    alpha1: 0,
    glow: false,
    rise: 0.15,
    drag: 1.6,
  };
}

/** One short flame from a burning engine. */
export function fireParticle(origin: Point3, random: Random): Particle {
  const { x, y, z } = around(origin, random, 0.3, 0);
  return {
    x,
    y,
    z,
    vx: 0,
    vy: between(random, 1.5, 2.5),
    vz: 0,
    age: 0,
    life: between(random, 0.35, 0.7),
    size0: between(random, 0.6, 1),
    size1: between(random, 0.2, 0.4),
    r: 1,
    g: between(random, 0.35, 0.6),
    b: 0.08,
    alpha0: 1,
    alpha1: 0,
    glow: true,
    rise: 1,
    drag: 1,
  };
}
