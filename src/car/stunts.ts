// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-066, REQ-067: what the player sees and hears of a slide and of a landing: marks and smoke of
 * the tyres, dust under the wheels, a shake of the view, and the numbers for the sound.
 */
import type { Object3D } from "three";
import type { Slide } from "../audio/drift";
import type { CarEffects } from "../fx";
import { emissionCount } from "../fx/explosion";
import { createRandom } from "../fx/random";
import { createTyreMarks } from "../fx/tyreMarks";
import { tyreSmoke } from "../fx/tyreSmoke";
import type { CarState } from "./physics";
import { skidOf, wheelSpots } from "./skid";
import type { VehicleSpec } from "./spec";

/** Puffs a second from a rear wheel that slides fully. */
const SMOKE = 26;
/** A landing faster than this (m/s) raises dust and shakes the view. */
const SOFT_LANDING = 3;

export function createStunts(options: {
  readonly parent: Object3D;
  readonly groundAt: (x: number, z: number) => number;
  /** True on grass and earth. */
  readonly softAt: (x: number, z: number) => boolean;
  readonly effects: Pick<CarEffects, "puff" | "dust" | "bump">;
}) {
  const { parent, groundAt, softAt, effects } = options;
  const marks = createTyreMarks(parent, groundAt);
  const random = createRandom(6606);
  let carry = 0;
  let slide: Slide | undefined;

  return {
    /** Tyre marks on the ground now. */
    get marks() {
      return marks.count;
    },
    /** The slide of the tail for the sound; undefined while the tyres grip. */
    get slide() {
      return slide;
    },
    /** One fixed step of the vehicle. */
    step(dt: number, car: CarState, spec: VehicleSpec): void {
      const { front, rear } = skidOf(car, spec);
      const spots = front > 0 || rear > 0 ? wheelSpots(car, spec) : [];
      const wheels = spots.map(({ x, z }, wheel) => ({
        wheel,
        x,
        z,
        strength: wheel < 2 ? front : rear,
        soft: softAt(x, z),
      }));
      marks.step(dt, wheels);
      const soft = softAt(car.x, car.z);
      const speed = Math.abs(car.speed);
      slide = rear > 0 ? { slip: rear, speed, soft } : undefined;
      const puffs = emissionCount(SMOKE * rear, dt, carry);
      carry = puffs.carry;
      const travel = car.heading - (car.tyres?.slipAngle ?? 0);
      const velocity = [car.speed * Math.sin(travel), car.speed * Math.cos(travel)] as const;
      for (let puff = 0; puff < puffs.count; puff++)
        for (const wheel of wheels.slice(2))
          effects.puff(
            tyreSmoke({ ...wheel, y: groundAt(wheel.x, wheel.z) }, velocity, wheel.soft, random),
          );
    },
    /** A landing at this speed (m/s, straight down). Returns the strength of its thump. */
    land(car: CarState, spec: VehicleSpec, speed: number): number {
      if (speed >= SOFT_LANDING) {
        for (const { x, z } of wheelSpots(car, spec))
          effects.dust({ x, y: groundAt(x, z), z }, Math.min(12, Math.round(speed)));
        effects.bump(Math.min(0.6, speed / 20));
      }
      return Math.min(1.5, speed / 6);
    },
  };
}
