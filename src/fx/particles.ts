// SPDX-License-Identifier: GPL-3.0-or-later
/** Billboard particles (smoke, fire, flash) as plain data; src/fx/index.ts draws them. */

export interface Particle {
  x: number;
  y: number;
  z: number;
  /** The ground below: the lower edge stays above it, because the ground would cut it off. */
  floor?: number;
  /** Velocity in m/s. */
  vx: number;
  vy: number;
  vz: number;
  /** Seconds since birth; the particle dies at life. */
  age: number;
  life: number;
  /** Diameter in m at birth and at death, linear in between. */
  size0: number;
  size1: number;
  /** Colour from 0 to 1. */
  r: number;
  g: number;
  b: number;
  /** Opacity at birth and at death, linear in between. */
  alpha0: number;
  alpha1: number;
  /** Glowing particles (fire, flash) add light; the others (smoke) cover what is behind. */
  glow: boolean;
  /** Upward acceleration in m/s² (hot smoke rises). */
  rise: number;
  /** Air drag in 1/s: the velocity shrinks by exp(-drag t). */
  drag: number;
}

export interface ParticlePool {
  readonly capacity: number;
  live: Particle[];
}

export function createParticlePool(capacity: number): ParticlePool {
  return { capacity, live: [] };
}

/** Adds a copy of the particle; a full pool drops its oldest one. */
export function emitParticle(pool: ParticlePool, particle: Particle): void {
  pool.live.push({ ...particle });
  if (pool.live.length > pool.capacity) pool.live.shift();
}

export function stepParticles(pool: ParticlePool, dt: number): void {
  for (const particle of pool.live) {
    particle.age += dt;
    particle.vy += particle.rise * dt;
    const slow = Math.exp(-particle.drag * dt);
    particle.vx *= slow;
    particle.vy *= slow;
    particle.vz *= slow;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.z += particle.vz * dt;
  }
  pool.live = pool.live.filter(({ age, life }) => age < life);
}

/**
 * Fills the vertex buffers and returns the particle count. The tint is premultiplied by the
 * opacity; glowing particles get alpha 0, so the one blend mode (one, one minus source alpha)
 * adds them like light and lays the smoke over the scene.
 */
export function writeParticles(
  pool: ParticlePool,
  position: Float32Array,
  tint: Float32Array,
  size: Float32Array,
): number {
  pool.live.forEach((particle, index) => {
    const t = particle.age / particle.life;
    const alpha = particle.alpha0 + (particle.alpha1 - particle.alpha0) * t;
    const width = particle.size0 + (particle.size1 - particle.size0) * t;
    const y = Math.max(particle.y, (particle.floor ?? -Infinity) + width / 2);
    position.set([particle.x, y, particle.z], index * 3);
    tint.set(
      [particle.r * alpha, particle.g * alpha, particle.b * alpha, particle.glow ? 0 : alpha],
      index * 4,
    );
    size[index] = width;
  });
  return pool.live.length;
}
