// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-066, REQ-067, REQ-081: what the player sees and hears of a slide and of a landing: marks and
 * smoke of the tyres, dust under the wheels, a shake of the view, and the numbers for the sound. And
 * the tracks that a vehicle leaves on soft ground.
 */
import type { Object3D } from "three";
import type { Slide } from "../audio/drift";
import type { CarEffects, Shaken } from "../fx";
import { emissionCount } from "../fx/explosion";
import { createRandom } from "../fx/random";
import { createTyreMarks, MARKS_SHOW, type Mark } from "../fx/tyreMarks";
import { tyreSmoke } from "../fx/tyreSmoke";
import type { CarState } from "./physics";
import { skidOf, wheelSpots } from "./skid";
import { redHatchback, type VehicleSpec } from "./spec";

type Pose = Pick<CarState, "x" | "z" | "heading">;
type Changing<T> = { -readonly [K in keyof T]: T[K] };

/** The wheels of a vehicle, and those of all players; the wheels of other cars have the next numbers. */
const WHEELS = 4;
const OTHERS = 4 * WHEELS;

/** From this share of soft ground on, a slide tears up earth instead of leaving rubber. */
const SOFT = 0.5;

/** How a wheel moves: whether it rolls on, and its slip on hard and on soft ground (0 to 1). */
interface Slip {
  readonly rolls: boolean;
  readonly hard: number;
  readonly soft: number;
}
const ROLLING: Slip = { rolls: true, hard: 0, soft: 0 };

/** Puffs a second from a rear wheel that slides fully. */
const SMOKE = 26;
/** A landing faster than this (m/s) raises dust and shakes the view. */
const SOFT_LANDING = 3;

/** The wheels of the vehicle of one player: what the marks and the smoke know about them. */
export interface Wheels {
  /** The number of the first one. */
  readonly first: number;
  /** The part of a puff of smoke that is still to come. */
  carry: number;
  /** The slide of the tail for the sound; undefined while the tyres grip. */
  slide: Slide | undefined;
}
/** `player`: 0, 1, … as the number of the player. */
export const newWheels = (player: number): Wheels => ({
  ...{ first: WHEELS * player, carry: 0, slide: undefined },
});

export function createStunts(options: {
  readonly parent: Object3D;
  readonly groundAt: (x: number, z: number) => number;
  /** The share of grass and earth from 0 to 1; undefined while the map of it is not loaded. */
  readonly softAt: (x: number, z: number) => number | undefined;
  readonly effects: Pick<CarEffects, "puff" | "dust" | "bump">;
  /** From where the players see the city now: one place for each view. */
  readonly eyes: () => readonly { readonly x: number; readonly z: number }[];
}) {
  const { parent, groundAt, softAt, effects, eyes } = options;
  const marks = createTyreMarks(parent, groundAt);
  const random = createRandom(6606);
  /** Used again for each wheel, so that a wheel needs no object of its own in each step. */
  const wheel: Changing<Mark> = {
    ...{ wheel: 0, x: 0, z: 0, look: "rubber", strength: 0, torn: 0 },
  };

  /**
   * The wheel so far ahead of the middle and to its left marks the ground, if there is a reason.
   * True on soft ground: this one answer also decides on the smoke and the sound.
   */
  function mark(
    number: number,
    { x, z, heading }: Pose,
    [ahead, left]: readonly [number, number],
    { print }: VehicleSpec,
    { rolls, hard, soft }: Slip,
  ): boolean {
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    wheel.wheel = number;
    wheel.x = x + ahead * sin + left * cos;
    wheel.z = z + ahead * cos - left * sin;
    const share = softAt(wheel.x, wheel.z);
    // While the map is not loaded, a slide off the road is on earth.
    const isSoft = (share ?? 1) >= SOFT;
    const slip = isSoft ? soft : hard;
    const rubber = !isSoft && slip > 0;
    wheel.look = rubber ? "rubber" : print.tread;
    wheel.torn = isSoft ? slip : 0;
    // Without the map only a slide is sure to leave something.
    wheel.strength = rubber || share === undefined ? slip : rolls ? share : share * slip;
    marks.roll(wheel);
    return isSoft;
  }

  /** The two tracks behind a vehicle, or the marks of its rear wheels: left and right. */
  function markRear(first: number, pose: Pose, spec: VehicleSpec, slip: Slip) {
    const { behind } = spec.print;
    return [1, -1].map((side, i) =>
      mark(first + i, pose, [-behind, (side * spec.track) / 2], spec, slip),
    );
  }

  return {
    /** All marks and tracks; the part of the effects hides it after an error (REQ-080). */
    mesh: marks.mesh,
    /** Marks of sliding tyres on the ground now. */
    get marks() {
      return marks.slides;
    },
    /** Pieces of tracks on soft ground now. */
    get tracks() {
      return marks.tracks;
    },
    /**
     * Another car on its wheels: a number of its own, and its place in this step. Before `step`.
     * The cars that no traffic has numbered have numbers below 0, and so do their wheels.
     * Too far from each eye it leaves nothing, so the store stays free for what the players see.
     */
    follow(id: number, car: Pose): void {
      if (!eyes().some((eye) => Math.hypot(car.x - eye.x, car.z - eye.z) <= MARKS_SHOW)) return;
      markRear((id < 0 ? 0 : OTHERS) + 2 * id, car, redHatchback, ROLLING);
    },
    /**
     * One fixed step of all marks of the city: those that rolled in it get longer, the others end.
     * It comes after `drive` and `follow`.
     */
    step(dt: number): void {
      marks.step(dt);
    },
    /** One fixed step of the vehicle of a player on its wheels. Before `step`. */
    drive(wheels: Wheels, dt: number, car: CarState, spec: VehicleSpec): void {
      const { front, rear } = skidOf(car, spec);
      let soft: readonly boolean[] = [];
      if (!car.flight) {
        // On the street a tyre that grips leaves nothing, also while the other axle slides.
        const slip = { rolls: true, hard: rear, soft: Math.max(front, rear) };
        soft = markRear(wheels.first + 2, car, spec, slip);
        if (front > 0) {
          const ahead = spec.wheelBase - spec.rearAxleOffset;
          const sliding = { rolls: false, hard: front, soft: front };
          mark(wheels.first, car, [ahead, spec.track / 2], spec, sliding);
          mark(wheels.first + 1, car, [ahead, -spec.track / 2], spec, sliding);
        }
      }
      const speed = Math.abs(car.speed);
      // One tyre on the street is enough for a squeal.
      wheels.slide = rear > 0 ? { slip: rear, speed, soft: soft.every(Boolean) } : undefined;
      const puffs = emissionCount(SMOKE * rear, dt, wheels.carry);
      wheels.carry = puffs.carry;
      const travel = car.heading - (car.tyres?.slipAngle ?? 0);
      const velocity = [car.speed * Math.sin(travel), car.speed * Math.cos(travel)] as const;
      for (let puff = 0; puff < puffs.count; puff++)
        wheelSpots(car, spec)
          .slice(2)
          .forEach(({ x, z }, i) =>
            effects.puff(
              tyreSmoke({ x, y: groundAt(x, z), z }, velocity, soft[i] === true, random),
            ),
          );
    },
    /**
     * A landing at this speed (m/s, straight down), which the player `whom` feels. Returns the strength
     * of its thump.
     */
    land(car: CarState, spec: VehicleSpec, speed: number, whom: Shaken): number {
      if (speed >= SOFT_LANDING) {
        for (const { x, z } of wheelSpots(car, spec))
          effects.dust({ x, y: groundAt(x, z), z }, Math.min(12, Math.round(speed)));
        effects.bump(Math.min(0.6, speed / 20), whom);
      }
      return Math.min(1.5, speed / 6);
    },
  };
}
