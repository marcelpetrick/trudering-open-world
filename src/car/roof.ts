// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-067: a vehicle that comes down from a jump on another car. Its roof holds the vehicle, which
 * slides on and off at the end, or creeps off when it is slow. So nothing moves it out sideways in
 * one step. Pure state, one step of 1/60 s at a time.
 */
import { CAR_SHAPES } from "../cars/carShapes";
import { boxContact, type Box, type CarBox } from "../cars/collision";
import { GRAVITY, type Flight, type GroundAt } from "./flight";
import { CAR_STEP_SECONDS, type CarState, type TyreState } from "./physics";
import type { VehicleSpec } from "./spec";

/** The lowest and the highest roof (m) of the cars on the streets. */
const HEIGHTS = CAR_SHAPES.map(({ height }) => height);
const [LOWEST, HIGHEST] = [Math.min(...HEIGHTS), Math.max(...HEIGHTS)];
/** The vehicle stays this much (m) higher than the roof, so that it still passes over the car. */
const SKIN = 0.01;
/** Metal on metal: the slide on the roof loses this speed (m/s) in each second. */
const GRIP = 4;
/** It creeps off the roof at this speed (m/s). */
const CREEP = 2;

/** A car that a vehicle may come down on. */
export interface Roof extends CarBox {
  readonly kind: "traffic" | "parked" | "police";
  /** Its ID in the traffic, or its row. */
  readonly id: number;
}

/** The first touch of a roof. */
export interface RoofHit {
  readonly roof: Roof;
  /** World [x, z] on the roof, as near to the middle of the vehicle as it goes. */
  readonly point: readonly [number, number];
  /** The falling speed in m/s. */
  readonly speed: number;
}

function onBox({ x, z, heading, halfLength, halfWidth }: Box, at: CarState): [number, number] {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const [dx, dz] = [at.x - x, at.z - z];
  const along = Math.min(halfLength, Math.max(-halfLength, dx * sin + dz * cos));
  const side = Math.min(halfWidth, Math.max(-halfWidth, dx * cos - dz * sin));
  return [x + along * sin + side * cos, z + along * cos - side * sin];
}

/**
 * The step in the air from `from` to `to` when it ends on a roof, else undefined. The tank stays on
 * none: it rolls over cars (REQ-058).
 */
export function stepOnRoof(
  from: CarState,
  to: CarState,
  { length, width, crushes }: Pick<VehicleSpec, "length" | "width" | "crushes">,
  groundAt: GroundAt,
  roofs: () => readonly Roof[],
): { readonly car: CarState; readonly hit: RoofHit } | undefined {
  const flight = from.flight as Flight;
  const above = to.flight?.above ?? 0;
  if (crushes || flight.above <= LOWEST || above > HIGHEST + SKIN) return undefined;
  const hull = { ...to, halfLength: length / 2, halfWidth: width / 2 };
  let roof: Roof | undefined;
  for (const box of roofs()) {
    const reached = flight.above > box.height && above <= box.height + SKIN;
    if (reached && box.height > (roof?.height ?? 0) && boxContact(hull, box)) roof = box;
  }
  if (!roof) return undefined;
  const top = roof.height + SKIN;
  const pace = Math.abs(to.speed);
  const change = GRIP * CAR_STEP_SECONDS;
  const next = pace > CREEP ? Math.max(CREEP, pace - change) : Math.min(CREEP, pace + change);
  return {
    car: {
      ...to,
      speed: to.speed < 0 ? -next : next,
      tyres: { ...(to.tyres as TyreState), yawRate: 0 },
      // The time and the way on a roof are no part of the jump.
      flight: { ...flight, y: groundAt(to.x, to.z) + top, climb: 0, above: top },
    },
    hit: {
      roof,
      point: onBox(roof, to),
      speed: Math.max(0, GRAVITY * CAR_STEP_SECONDS - flight.climb),
    },
  };
}

/**
 * Something stands in the way of a vehicle on a roof: it creeps on a quarter turn further round,
 * until a side is free.
 */
export function turnOnRoof(car: CarState, { tyres: flying, speed }: CarState): CarState {
  // A vehicle in the air always has the motion of its tyres (flyStep).
  const tyres = flying as TyreState;
  return {
    ...car,
    speed: speed < 0 ? -CREEP : CREEP,
    tyres: { ...tyres, slipAngle: tyres.slipAngle + Math.PI / 2 },
  };
}
