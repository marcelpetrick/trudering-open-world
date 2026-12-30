// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What the game tells the sound (REQ-019, REQ-028): the ground under the walker, the feet that
 * land in a step, how loud a honk is at its distance, when the horns move, and the engine of the
 * player's car. Pure.
 */
import type { CarState } from "../car/physics";
import type { VehicleSpec } from "../car/spec";
import type { PlayerPlace } from "../game/playerPlace";
import type { RoadSurface } from "../roads/height";
import type { Part } from "../guard/parts";
import { tyreSound } from "./car";
import type { EngineSpec } from "./engine";
import type { AudioApi, AudioMode, RollingNoise } from "./facade";
import type { Surface } from "./footsteps";
import type { HornEar, HornPlace } from "./horn";

/** A honk is at full level up to this distance, in metres. */
export const HONK_NEAR = 5;
/** A honk this far away or farther is not heard, in metres. */
export const HONK_FAR = 250;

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

/**
 * REQ-078: once per frame, the horns move with their cars. The ears are read here and not in the sound:
 * an error in them is none of the sound (REQ-080). Nothing is read while no horn sounds.
 */
export function moveHorns(
  audio: Pick<AudioApi, "honking" | "horns">,
  ears: () => HornEar | readonly HornEar[],
  placeOf: (id: number) => HornPlace | undefined,
): void {
  if (audio.honking()) audio.horns(ears(), placeOf);
}

/** The own car honks as number 0, which no car of the traffic has. */
export const OWN_CAR = 0;

/** Where a car that honks is. An error in the traffic belongs to `people` (REQ-080). */
export function hornPlaces(
  people: Pick<Part, "run">,
  carAt: (id: number) => HornPlace | undefined,
  own: () => { readonly x: number; readonly z: number },
): (id: number) => HornPlace | undefined {
  return (id) => {
    if (id !== OWN_CAR) return people.run(() => carAt(id), undefined);
    const { x, z } = own();
    return { x, z, vx: 0, vz: 0 };
  };
}

/**
 * The engine runs only while the player drives: a vehicle that waits for the airplane is off. The
 * bicycle has none (REQ-093).
 */
export function soundMode(
  { state }: Pick<PlayerPlace, "state">,
  { cylinders }: Pick<VehicleSpec, "cylinders">,
): AudioMode {
  return state === "car" && cylinders > 0 ? "car" : "walk";
}

/** The thin tyres of the bicycle are this loud, as a share of those of a car. */
const THIN_TYRES = 0.3;

/** REQ-093: the tyres of a vehicle without an engine; one with an engine brings their noise along. */
export function rollingNoise(
  { cylinders }: Pick<VehicleSpec, "cylinders">,
  { speed, flight }: Pick<CarState, "speed" | "flight">,
  surface: RoadSurface | undefined,
): RollingNoise | undefined {
  if (cylinders > 0) return undefined;
  const { gain, cutoffHz } = tyreSound({ speed, surface, airborne: flight !== undefined });
  return { gain: THIN_TYRES * gain, cutoffHz };
}

/** The engine, the brakes and the gearbox of a vehicle, for its sound. */
export interface VehicleSound {
  readonly engine: EngineSpec;
  readonly brakeDecel: number;
  /** How long a gear shift closes the throttle, in seconds. */
  readonly shiftSeconds: number;
}

export function carAudioOptions(
  spec: Pick<
    VehicleSpec,
    "idleRpm" | "redlineRpm" | "brakeDecel" | "cylinders" | "shiftPause" | "sound"
  >,
): VehicleSound {
  const { idleRpm, redlineRpm, cylinders, sound } = spec;
  return {
    engine: { idleRpm, redlineRpm, cylinders, ...(sound && { timbre: sound }) },
    brakeDecel: spec.brakeDecel,
    shiftSeconds: spec.shiftPause,
  };
}

/** Speed (m/s) of the faster track, also of a tank that turns on the spot; undefined on wheels. */
export function trackSpeed(
  spec: Pick<VehicleSpec, "tracks" | "track">,
  car: Pick<CarState, "speed" | "tyres">,
): number | undefined {
  if (!spec.tracks) return undefined;
  return Math.abs(car.speed) + (Math.abs(car.tyres?.yawRate ?? 0) * spec.track) / 2;
}
