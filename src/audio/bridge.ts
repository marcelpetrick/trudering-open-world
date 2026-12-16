// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What the game tells the sound (REQ-019, REQ-028): the ground under the walker, the feet that
 * land in a step, how loud a honk is at its distance, and the engine of the player's car. Pure.
 */
import type { VehicleSpec } from "../car/spec";
import type { RoadSurface } from "../roads/height";
import type { EngineSpec } from "./engine";
import type { Surface } from "./footsteps";

/** A honk is at full level up to this distance, in metres. */
export const HONK_NEAR = 5;
/** A honk this far away or farther is not heard, in metres. */
export const HONK_FAR = 250;
/** The red hatchback has a four-cylinder engine. */
const CYLINDERS = 4;

/** Footstep sound for the road surface under the foot; grass off the road or without roads. */
export function groundSurface(road: RoadSurface | undefined): Surface {
  if (road === "carriageway") return "asphalt";
  if (road === "sidewalk") return "paving";
  return "grass";
}

/** The feet of the gait: each stands on the ground or swings; its spot is in the figure frame. */
export interface Feet {
  readonly feet: readonly { readonly planted: boolean; readonly x: number; readonly z: number }[];
}

/** Where the walker stands: heading 0 faces +z, a positive heading turns towards +x. */
export interface Body {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

/**
 * The world spots of the feet that landed between two gait states (a swinging foot that is
 * planted now), so the footstep sounds of the ground under that foot.
 */
export function landings(before: Feet, after: Feet, body: Body): { x: number; z: number }[] {
  const sin = Math.sin(body.heading);
  const cos = Math.cos(body.heading);
  return after.feet
    .filter((foot, i) => foot.planted && before.feet[i]?.planted === false)
    .map((foot) => ({
      x: body.x + foot.x * cos + foot.z * sin,
      z: body.z - foot.x * sin + foot.z * cos,
    }));
}

/** Level of a honk at a distance in metres: 1 near, 1 / distance beyond, 0 far away. */
export function honkGain(distance: number): number {
  if (!(distance < HONK_FAR)) return 0;
  return HONK_NEAR / Math.max(distance, HONK_NEAR);
}

/** Engine and braking of the sound, taken from the car. */
export function carAudioOptions(spec: Pick<VehicleSpec, "idleRpm" | "redlineRpm" | "brakeDecel">): {
  engine: EngineSpec;
  brakeDecel: number;
} {
  return {
    engine: { idleRpm: spec.idleRpm, redlineRpm: spec.redlineRpm, cylinders: CYLINDERS },
    brakeDecel: spec.brakeDecel,
  };
}
