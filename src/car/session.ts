// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The life of the player's car: driving with crash damage, the explosion at 0 % and the new
 * car at the spawn point after the wreck has burnt out (owner 2026-12-15). Pure state: the
 * scene glue in main.ts turns the events into effects, the HUD and sound.
 */
import { collideCar, type CarCollisionGrid, type CrashContact } from "./collision";
import { FULL_HEALTH, recordCrash, stepDamage, type CrashEvent, type DamageState } from "./damage";
import type { RoadSurface } from "../roads/height";
import {
  CAR_STEP_SECONDS,
  stepCar,
  surfaceTraction,
  type CarInput,
  type CarState,
} from "./physics";
import { redHatchback } from "./spec";

/** The burnt wreck stays this long (s) before the new car appears. */
export const WRECK_SECONDS = 8;

export type CarPose = Pick<CarState, "x" | "z" | "heading">;

export interface CarSession {
  readonly car: CarState;
  readonly damage: DamageState;
  /** Seconds since the explosion while the car is a wreck; undefined while it drives. */
  readonly wreck: number | undefined;
}

export type CarEvent =
  | { readonly type: "crash"; readonly crash: CrashEvent }
  | { readonly type: "explode"; readonly x: number; readonly z: number; readonly heading: number }
  | { readonly type: "respawn"; readonly car: CarState };

interface SessionStep {
  readonly session: CarSession;
  readonly events: CarEvent[];
}

export function newCarSession(spawn: CarPose): CarSession {
  return {
    car: { x: spawn.x, z: spawn.z, heading: spawn.heading, speed: 0, steerAngle: 0 },
    damage: FULL_HEALTH,
    wreck: undefined,
  };
}

/** Emit one crash; at 0 % the car stops dead and becomes a wreck. */
function applyDamage(
  session: CarSession,
  car: CarState,
  { state: damage, crash }: ReturnType<typeof stepDamage>,
): SessionStep {
  if (!crash) return { session: { ...session, car, damage }, events: [] };
  const events: CarEvent[] = [{ type: "crash", crash }];
  if (damage.health > 0) return { session: { ...session, car, damage }, events };
  events.push({ type: "explode", x: car.x, z: car.z, heading: car.heading });
  return { session: { car: { ...car, speed: 0 }, damage, wreck: 0 }, events };
}

/**
 * One 60 Hz tick. A wreck ignores the input; once it has burnt for WRECK_SECONDS and the
 * spawn point is free (canRespawn), a new car stands there.
 */
export function stepCarSession(
  session: CarSession,
  input: CarInput,
  grid: CarCollisionGrid,
  options: {
    spawn: CarPose;
    canRespawn?: boolean;
    /** Scene tests record each contact of the car (see collideCar). */
    observe?: ((obstacle: SceneObstacle, incomingSpeedMps: number) => void) | undefined;
    /**
     * Road surface at a point (REQ-027): read under the car centre before each tick. Without
     * road data the car has the full drive force of the carriageway.
     */
    surfaceAt?: ((x: number, z: number) => RoadSurface) | undefined;
  },
): SessionStep {
  if (session.wreck !== undefined) {
    const wreck = session.wreck + CAR_STEP_SECONDS;
    // Half a tick of slack: a sum of 1/60 s steps falls a hair short of whole seconds.
    if (wreck >= WRECK_SECONDS - CAR_STEP_SECONDS / 2 && (options.canRespawn ?? true)) {
      const fresh = newCarSession(options.spawn);
      return { session: fresh, events: [{ type: "respawn", car: fresh.car }] };
    }
    return { session: { ...session, wreck }, events: [] };
  }
  const ground = options.surfaceAt?.(session.car.x, session.car.z) ?? "carriageway";
  const { car, contact, obstacle } = collideCar(
    grid,
    session.car,
    stepCar(session.car, input, redHatchback, surfaceTraction(ground)),
    options.observe,
  );
  return applyDamage(session, car, stepDamage(session.damage, contact, CAR_STEP_SECONDS, obstacle));
}

/** A new crash from traffic. The traffic detector calls this once when a contact begins. */
export function reportCarCrash(session: CarSession, contact: CrashContact): SessionStep {
  if (session.wreck !== undefined) return { session, events: [] };
  return applyDamage(session, session.car, recordCrash(session.damage, contact));
}

/** Distances (m) from the car centre at which the player may land after the explosion. */
const EJECT_RINGS = [3, 4.5, 6, 9];
/** Directions in car space, the driver's side (local +x) first. */
const EJECT_DIRECTIONS = [0, 4, 2, 6, 1, 7, 3, 5].map((step) => (step * Math.PI) / 4);

/**
 * Where the explosion throws the player: the first free spot on rings around the car, the
 * driver's side first. When every spot is blocked the caller can use a known free location.
 */
export function ejectSpot(
  car: CarPose,
  isFree: (x: number, z: number) => boolean,
): { x: number; z: number } | undefined {
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const spots = EJECT_RINGS.flatMap((distance) =>
    EJECT_DIRECTIONS.map((angle) => {
      const side = distance * Math.cos(angle);
      const along = distance * Math.sin(angle);
      return { x: car.x + side * cos + along * sin, z: car.z - side * sin + along * cos };
    }),
  );
  return spots.find(({ x, z }) => isFree(x, z));
}
