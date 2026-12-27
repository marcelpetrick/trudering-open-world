// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The life of the player's car: driving with crash damage, the explosion at 0 % and the new
 * car at the spawn point after the wreck has burnt out (owner 2026-12-15). Pure state: the
 * scene glue in main.ts turns the events into effects, the HUD and sound.
 */
import { breakUnder, driveThrough, type Breaks, type Broken } from "./breakThrough";
import {
  collideCar,
  rolledOver,
  type CarCollisionGrid,
  type CrashContact,
  type RolledOver,
} from "./collision";
import { keepRolling, stepPush, withPush, type Push } from "./crush";
import { flyStep, landingImpact, leaveGround, type Landing } from "./flight";
import type { ContainsPoint } from "../game/worldArea";
import { kerbContact, type RoadProbe } from "./roadDamage";
import {
  driveFactor,
  FULL_HEALTH,
  MIN_IMPACT_SPEED,
  stepDamage,
  withoutDamage,
  type CrashEvent,
  type DamageState,
} from "./damage";
import type { RoadSurface } from "../roads/height";
import {
  CAR_STEP_SECONDS,
  stepCar,
  surfaceGrip,
  surfaceTraction,
  type CarInput,
  type CarState,
} from "./physics";
import { stepOnRoof, turnOnRoof, type Roof, type RoofHit } from "./roof";
import { redHatchback, type VehicleSpec } from "./spec";
import { bendFromDrift, driftAngle, hardDrift, wheelPull } from "./wheelDamage";

/** The burnt wreck stays this long (s) before the new car appears. */
export const WRECK_SECONDS = 8;

export type CarPose = Pick<CarState, "x" | "z" | "heading">;

export interface CarSession {
  readonly car: CarState;
  readonly damage: DamageState;
  readonly drift?: { readonly angle: number; readonly seconds: number };
  /** REQ-058: what the tank presses against at full throttle. */
  readonly push?: Push | undefined;
  /** Seconds since the explosion while the car is a wreck; undefined while it drives. */
  readonly wreck: number | undefined;
}

export type CarEvent =
  | { readonly type: "crash"; readonly crash: CrashEvent }
  | { readonly type: "explode"; readonly x: number; readonly z: number; readonly heading: number }
  | { readonly type: "respawn"; readonly car: CarState }
  /** REQ-067: the end of a jump. */
  | ({ readonly type: "land" } & Landing)
  /** REQ-067: it came down on another car, which takes its share of the hit. */
  | ({ readonly type: "roof" } & RoofHit)
  /** REQ-058: it rolled over a post or a parked car at `speed` m/s; take it out of the grid. */
  | (RolledOver & { readonly type: "crush"; readonly speed: number });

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

/** Stop at the last playable pose without adding a contact or carrying tyre slip. */
export function limitCar(previous: CarState, next: CarState, contains?: ContainsPoint): CarState {
  if (contains?.(next.x, next.z) !== false) return next;
  const stopped = { ...next, x: previous.x, z: previous.z, heading: previous.heading, speed: 0 };
  delete stopped.tyres;
  return stopped;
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
  // The wreck does not move any more, so one that was in the air lies on the ground.
  const still = { ...car, speed: 0 };
  delete still.flight;
  return { session: { car: still, damage, wreck: 0 }, events };
}

/** REQ-067: a hard landing is a hit from below at the nose, which comes down first. */
function hitBelow(
  car: CarPose,
  { length }: VehicleSpec,
  kind: "ground" | "car",
  impactSpeed: number,
): CrashContact | undefined {
  if (impactSpeed === 0) return undefined;
  const [dx, dz] = [Math.sin(car.heading), Math.cos(car.heading)];
  const point = [car.x + (dx * length) / 2, car.z + (dz * length) / 2] as const;
  return { kind, point, normal: [-dx, -dz], impactSpeed };
}

/** Rise by run of the ground from the rear to the front axle. */
function slopeUnder(car: CarPose, { wheelBase }: VehicleSpec, groundAt: RoadProbe["groundAt"]) {
  const x = (Math.sin(car.heading) * wheelBase) / 2;
  const z = (Math.cos(car.heading) * wheelBase) / 2;
  return (groundAt(car.x + x, car.z + z) - groundAt(car.x - x, car.z - z)) / wheelBase;
}

/**
 * REQ-059: the damage of everything that gave way in one step. Each is a hit of its own, so it
 * neither waits for the cooldown (A-12) nor starts it: a house right behind a hedge still counts.
 */
function applyBroken(
  session: CarSession,
  car: CarState,
  broken: readonly Broken[],
  harmful: boolean,
  { damageShare }: VehicleSpec,
): SessionStep {
  let current = session;
  const events: CarEvent[] = [];
  for (const { contact, obstacle } of broken) {
    const { damage } = current;
    const hit = stepDamage(
      { ...damage, contacts: new Map() },
      contact,
      0,
      obstacle,
      car,
      damageShare,
    );
    const kept = { ...hit, state: { ...hit.state, contacts: damage.contacts } };
    const step = applyDamage(current, car, harmful ? kept : withoutDamage(damage, kept));
    events.push(...step.events);
    current = step.session;
    if (current.wreck !== undefined) break;
  }
  return { session: current, events };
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
    road?: RoadProbe | undefined;
    contains?: ContainsPoint;
    /** False with car damage switched off (REQ-052): crashes happen but leave the car as it is. */
    damage?: boolean;
    /** The vehicle that drives; the red hatchback without it. */
    spec?: VehicleSpec;
    /** REQ-059: breaks what the car runs into; without it every obstacle holds. */
    breaks?: Breaks | undefined;
    /** REQ-067: the cars that the vehicle may come down on; asked only at that height. */
    roofs?: (() => readonly Roof[]) | undefined;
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
  const { damage, car: previous } = session;
  const spec = options.spec ?? redHatchback;
  const { road } = options;
  const flown = previous.flight && road ? flyStep(previous, input, spec, road.groundAt) : undefined;
  const roof =
    flown &&
    road &&
    options.roofs &&
    stepOnRoof(previous, flown.car, spec, road.groundAt, options.roofs);
  const proposal =
    roof?.car ??
    flown?.car ??
    stepCar(
      previous,
      input,
      spec,
      surfaceTraction(ground, spec) * driveFactor(damage),
      wheelPull(damage),
      surfaceGrip(ground, spec),
      road && slopeUnder(previous, spec, road.groundAt),
    );
  const angle = flown ? 0 : driftAngle(proposal);
  // A-65: a slide that the player holds with the gas is no abuse of the wheels; a long one on the
  // handbrake and a spin still are.
  const heldSlide = proposal.tyres?.loose === 1 && !input.handbrake;
  const drifting = !heldSlide && hardDrift(previous.speed, angle);
  const last = session.drift;
  const held = drifting && last && Math.sign(angle) === Math.sign(last.angle) ? last.seconds : 0;
  const drift = { angle, seconds: drifting ? held + CAR_STEP_SECONDS : 0 };
  if (spec.crushes && options.breaks && !flown) breakUnder(grid, previous, spec, options.breaks);
  const { result, broken } = driveThrough(
    (from, to, without) =>
      collideCar(grid, from, to, options.observe, proposal.tyres?.slipAngle, spec, without),
    previous,
    proposal,
    spec,
    // The bicycle breaks nothing, however fast it comes (REQ-093).
    withPush(spec.soft ? undefined : options.breaks, session.push, spec),
  );
  const { car: found, contact, obstacle } = result;
  const push = stepPush(session.push, result, input, spec);
  const inside = limitCar(previous, found, options.contains);
  const limited = roof && (contact || inside !== found) ? turnOnRoof(inside, proposal) : inside;
  const crushed = spec.crushes && !limited.flight ? rolledOver(grid, limited, spec) : [];
  const keep = crushed.reduce((share, { kind }) => share * keepRolling(kind, spec), 1);
  const rolled = keep < 1 ? { ...limited, speed: limited.speed * keep } : limited;
  const flight = road && !flown ? leaveGround(previous, rolled, spec, road.groundAt) : undefined;
  const car = flight ? { ...rolled, flight } : rolled;
  const through = applyBroken(session, car, broken, options.damage !== false, spec);
  if (through.session.wreck !== undefined) return through;
  const worn = through.session.damage;
  const kerb =
    !contact && road && spec.kerbHurts && !flown && !flight
      ? kerbContact(previous, car, road, spec)
      : undefined;
  const landing = roof ? undefined : flown?.landing;
  // A soft touch of a roof is no hit; a car that slides on it touches it anew in each step.
  const fall = roof && roof.hit.speed >= MIN_IMPACT_SPEED ? roof.hit : undefined;
  const other =
    kerb ??
    (fall && hitBelow(car, spec, "car", fall.speed)) ??
    (landing && hitBelow(car, spec, "ground", landingImpact(landing.speed, spec)));
  const resolved = stepDamage(
    bendFromDrift(worn, previous.speed, drift.angle, drift.seconds),
    contact ?? other,
    CAR_STEP_SECONDS,
    obstacle ?? other?.kind,
    car,
    spec.damageShare,
  );
  const after = applyDamage(
    { ...session, drift, push },
    car,
    options.damage === false ? withoutDamage(worn, resolved) : resolved,
  );
  const speed = Math.abs(limited.speed);
  const flat = crushed.map((thing): CarEvent => ({ ...thing, type: "crush", speed }));
  const lands = landing ? [{ ...landing, type: "land" } as const] : [];
  const falls = fall ? [{ ...fall, type: "roof" } as const] : [];
  return { ...after, events: [...through.events, ...flat, ...lands, ...falls, ...after.events] };
}

/**
 * A new crash from traffic. The traffic detector calls this once when a contact begins. With
 * `harmful` false (car damage off, REQ-052) the crash leaves the car as it is.
 */
export function reportCarCrash(
  session: CarSession,
  contact: CrashContact,
  harmful = true,
  { damageShare }: Pick<VehicleSpec, "damageShare"> = redHatchback,
): SessionStep {
  if (session.wreck !== undefined) return { session, events: [] };
  const { car, damage } = session;
  const resolved = stepDamage(damage, contact, 0, contact.kind, car, damageShare);
  return applyDamage(session, car, harmful ? resolved : withoutDamage(damage, resolved));
}

/** Distances (m) from the middle of the red car at which the player may land after the explosion. */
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
  { length }: Pick<VehicleSpec, "length"> = redHatchback,
): { x: number; z: number } | undefined {
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  // A longer vehicle throws the player as much farther out.
  const longer = Math.max(0, length - redHatchback.length) / 2;
  const spots = EJECT_RINGS.flatMap((ring) =>
    EJECT_DIRECTIONS.map((angle) => {
      const distance = ring + longer;
      const side = distance * Math.cos(angle);
      const along = distance * Math.sin(angle);
      return { x: car.x + side * cos + along * sin, z: car.z - side * sin + along * cos };
    }),
  );
  return spots.find(({ x, z }) => isFree(x, z));
}
