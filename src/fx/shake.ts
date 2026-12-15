// SPDX-License-Identifier: GPL-3.0-or-later
/** Camera shake after the explosion: a fast wobble that fades out. */

export const SHAKE_SECONDS = 1.2;
/** Largest offset per axis (m) at strength 1. */
const AMPLITUDE = 0.4;

/** Offset to add to the camera position, age seconds after the blast. */
export function cameraShake(age: number, strength: number): { x: number; y: number; z: number } {
  if (age < 0 || age >= SHAKE_SECONDS) return { x: 0, y: 0, z: 0 };
  const size = AMPLITUDE * strength * (1 - age / SHAKE_SECONDS) ** 2;
  return {
    x: size * Math.sin(age * 47),
    y: size * Math.sin(age * 61 + 1),
    z: size * Math.sin(age * 53 + 2),
  };
}
