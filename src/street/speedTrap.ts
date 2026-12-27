// SPDX-License-Identifier: GPL-3.0-or-later
export interface Point2 {
  readonly x: number;
  readonly z: number;
}

/** A camera gate from streetlife.json: a line across the road at (x, z). */
export interface SpeedTrapRecord {
  readonly x: number;
  readonly z: number;
  /** Direction along the road, radians from +x toward +z. */
  readonly heading: number;
  /** Speed limit in km/h. */
  readonly limit: number;
  /** Half the gate length across the road, in metres. */
  readonly reach: number;
  /** The mapped street name for a scripted camera. */
  readonly street?: string;
  readonly camera: readonly [number, number];
}

export interface SpeedTrapHit {
  index: number;
  kmh: number;
  limit: number;
}

/**
 * The fixed cameras of the map stand only in the scenes of the tests. In the game the speed checks
 * change their places (REQ-094, src/police/checks). `mode` is that of the build.
 */
export const hasFixedCameras = (mode: string, address: string): boolean =>
  mode === "scene-test" && new URLSearchParams(address).get("scene") === "1";

/** A camera fires again only after the car has been farther than this from its gate. */
export const REARM_DISTANCE = 30;
/** A move longer than this in one tick is a jump (a respawn or teleport), not a pass. */
export const MAX_TICK_DISTANCE = 20;
export const FLASH_MS = 400;
const COOLDOWN_MS = 3000;
const FLASH_PEAK = 0.6;

/** Opacity of the red full-screen flash, `elapsed` ms after the camera fired. */
export function flashOpacity(elapsed: number): number {
  return elapsed >= 0 && elapsed < FLASH_MS ? FLASH_PEAK * (1 - elapsed / FLASH_MS) : 0;
}

/**
 * Watches the car between two ticks. A camera fires when the car crosses its gate in the
 * road faster than the limit, once per pass. Measure the side offset where the tick
 * crosses the gate and compare speed before rounding.
 */
export function createSpeedTrapWatch(traps: readonly SpeedTrapRecord[]) {
  const armed = traps.map(() => true);
  const firedAt = traps.map(() => -Infinity);
  return {
    observe(
      previous: Point2,
      next: Point2,
      beforeSpeed: number,
      now = 0,
      afterSpeed = beforeSpeed,
    ): SpeedTrapHit | null {
      let hit: SpeedTrapHit | null = null;
      const jumped = Math.hypot(next.x - previous.x, next.z - previous.z) > MAX_TICK_DISTANCE;
      traps.forEach((trap, index) => {
        const dx = Math.cos(trap.heading);
        const dz = Math.sin(trap.heading);
        const before = (previous.x - trap.x) * dx + (previous.z - trap.z) * dz;
        const after = (next.x - trap.x) * dx + (next.z - trap.z) * dz;
        if (Math.hypot(next.x - trap.x, next.z - trap.z) > REARM_DISTANCE) armed[index] = true;
        const crossed = (before < 0 && after >= 0) || (before > 0 && after <= 0);
        const coolingDown = now - (firedAt[index] as number) < COOLDOWN_MS;
        if (!armed[index] || coolingDown || !crossed || jumped) return;
        // Where the tick crosses the gate line.
        const t = before / (before - after);
        const x = previous.x + (next.x - previous.x) * t - trap.x;
        const z = previous.z + (next.z - previous.z) * t - trap.z;
        const speed = Math.abs(beforeSpeed + (afterSpeed - beforeSpeed) * t);
        if (Math.abs(x * dz - z * dx) <= trap.reach && speed > trap.limit / 3.6) {
          const kmh = Math.round(speed * 3.6);
          armed[index] = false;
          firedAt[index] = now;
          hit ??= { index, kmh, limit: trap.limit };
        }
      });
      return hit;
    },
  };
}
