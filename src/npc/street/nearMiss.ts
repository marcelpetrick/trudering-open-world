// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-088: when the player has narrowly missed somebody (A-88). A person who jumps away from the
 * player's vehicle is watched until its back has passed them. A player who stops or turns back
 * before that has missed nobody. Pure. REQ-088: not used by the game until the street life opens.
 */
import { wayOf, type Box, type MovingCar } from "../../cars/collision";
import { FLEE_SPEED, PERSON_RADIUS } from "../pedestrians";
import { ROUNDING } from "./startRules";

export interface XZ {
  readonly x: number;
  readonly z: number;
}

/** The vehicle of the player: a bicycle, a car, a bus or a tank, with its size. */
export type Passer = Box & Pick<MovingCar, "speed" | "tyres">;

export interface Miss {
  readonly person: number;
  /** Where they stood when the back of the vehicle had passed. */
  readonly x: number;
  readonly z: number;
  /** The smallest gap (m) between their body and the vehicle. */
  readonly gap: number;
  /** The time (s) from which they mutter about it. */
  readonly due: number;
}

/** Slower than this (m/s) the player only manoeuvres. */
export const MISS_SPEED = 15 / 3.6;
/** The back of the vehicle passes within this time (s) after the jump ... */
export const MISS_SECONDS = 3.5;
/** ... and the gap (m) was at most this. */
export const MISS_GAP = 2.2;
/** The afterthought comes this long (s) after the jump: the short shout is over then. */
export const MUTTER_AFTER = 2.2;
/** A push out of a wall or another car moves the vehicle by less than this in a step (m). */
const PUSH = 1;

interface Jump {
  readonly at: number;
  /** 1 when the vehicle came forwards, -1 in reverse. */
  readonly sign: number;
  gap: number;
}

/** The gap (m) between the body of a person and a vehicle; less than 0 inside it. */
function gapTo(box: Box, { x, z }: XZ): number {
  const [sin, cos] = [Math.sin(box.heading), Math.cos(box.heading)];
  const [dx, dz] = [x - box.x, z - box.z];
  const along = Math.max(0, Math.abs(dx * sin + dz * cos) - box.halfLength);
  const side = Math.max(0, Math.abs(dx * cos - dz * sin) - box.halfWidth);
  return Math.hypot(along, side) - PERSON_RADIUS;
}

export function createNearMisses() {
  const jumps = new Map<number, Jump>();
  let last: (XZ & { readonly speed: number; readonly time: number }) | undefined;

  /** True when the vehicle did not drive here, but was put here, as by a reset. */
  function wasPut({ x, z, speed }: Passer, time: number): boolean {
    if (!last) return false;
    const fastest = Math.max(Math.abs(speed), Math.abs(last.speed));
    return Math.hypot(x - last.x, z - last.z) > fastest * (time - last.time) + PUSH;
  }

  return {
    /** Somebody jumped aside. Only the vehicle of the player counts, from MISS_SPEED on. */
    jumped(person: number, by: "player" | "other" | undefined, { speed }: Passer, time: number) {
      if (by !== "player" || Math.abs(speed) < MISS_SPEED) return;
      jumps.set(person, { at: time, sign: Math.sign(speed), gap: Infinity });
    },
    /**
     * Call it once in each step, also without a vehicle. Returns the misses that this step has
     * confirmed. `placeOf` is undefined for somebody who is not there any more.
     */
    step(
      time: number,
      vehicle: Passer | undefined,
      placeOf: (person: number) => XZ | undefined,
    ): Miss[] {
      const misses: Miss[] = [];
      if (!vehicle || wasPut(vehicle, time)) jumps.clear();
      last = vehicle && { x: vehicle.x, z: vehicle.z, speed: vehicle.speed, time };
      if (vehicle) {
        const [wayX, wayZ] = wayOf(vehicle);
        for (const [person, jump] of jumps) {
          const place = placeOf(person);
          if (!place || time - jump.at > MISS_SECONDS + ROUNDING) {
            jumps.delete(person);
            continue;
          }
          const { x, z } = place;
          jump.gap = Math.min(jump.gap, gapTo(vehicle, place));
          const ahead = jump.sign * ((x - vehicle.x) * wayX + (z - vehicle.z) * wayZ);
          if (ahead <= -(vehicle.halfLength + PERSON_RADIUS)) {
            jumps.delete(person);
            const due = Math.max(time, jump.at + MUTTER_AFTER);
            if (jump.gap <= MISS_GAP) misses.push({ person, x, z, gap: jump.gap, due });
          } else if (jump.sign * vehicle.speed <= FLEE_SPEED) jumps.delete(person);
        }
      }
      return misses;
    },
  };
}
