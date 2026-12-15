// SPDX-License-Identifier: GPL-3.0-or-later
export interface Point2 {
  readonly x: number;
  readonly z: number;
}

/** A camera gate from streetlife.json: a line across the road at (x, z). */
export interface SpeedTrapRecord {
  readonly x: number;
  readonly z: number;
  /** Measured travel direction, radians from +x toward +z. */
  readonly heading: number;
  /** Speed limit in km/h. */
  readonly limit: number;
  /** Half the gate length across the road, in metres. */
  readonly reach: number;
  readonly camera: readonly [number, number];
}

export interface SpeedTrapHit {
  index: number;
  kmh: number;
  limit: number;
  message: string;
}

/** A camera fires again only after the car has been farther than this from its gate. */
export const REARM_DISTANCE = 30;
/** A move longer than this in one tick is a jump (a respawn or teleport), not a pass. */
export const MAX_TICK_DISTANCE = 20;
export const FLASH_MS = 150;
const FLASH_PEAK = 0.6;

export function speedMessage(kmh: number, limit: number): string {
  return `Speed camera! ${kmh.toFixed(1)} km/h (limit ${limit} km/h)`;
}

/** Opacity of the red full-screen flash, `elapsed` ms after the camera fired. */
export function flashOpacity(elapsed: number): number {
  return elapsed >= 0 && elapsed < FLASH_MS ? FLASH_PEAK * (1 - elapsed / FLASH_MS) : 0;
}

/**
 * Watches the car between two ticks. A camera fires when the car crosses its gate in the
 * measured direction faster than the limit, once per pass. The side offset is taken where
 * the tick crosses the gate; the speed is compared unrounded and shown to 0.1 km/h.
 */
export function createSpeedTrapWatch(traps: readonly SpeedTrapRecord[]) {
  const armed = traps.map(() => true);
  return {
    observe(previous: Point2, next: Point2, speed: number): SpeedTrapHit | null {
      const fast = (limit: number) => Math.abs(speed) > limit / 3.6;
      const kmh = Math.round(Math.abs(speed) * 36) / 10;
      let hit: SpeedTrapHit | null = null;
      const jumped = Math.hypot(next.x - previous.x, next.z - previous.z) > MAX_TICK_DISTANCE;
      traps.forEach((trap, index) => {
        const dx = Math.cos(trap.heading);
        const dz = Math.sin(trap.heading);
        const before = (previous.x - trap.x) * dx + (previous.z - trap.z) * dz;
        const after = (next.x - trap.x) * dx + (next.z - trap.z) * dz;
        if (Math.hypot(next.x - trap.x, next.z - trap.z) > REARM_DISTANCE) armed[index] = true;
        if (!armed[index] || !(before < 0 && after >= 0) || jumped || !fast(trap.limit)) return;
        // Where the tick crosses the gate line.
        const t = before / (before - after);
        const x = previous.x + (next.x - previous.x) * t - trap.x;
        const z = previous.z + (next.z - previous.z) * t - trap.z;
        if (Math.abs(x * dz - z * dx) <= trap.reach) {
          armed[index] = false;
          hit ??= { index, kmh, limit: trap.limit, message: speedMessage(kmh, trap.limit) };
        }
      });
      return hit;
    },
  };
}
