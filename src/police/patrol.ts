// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police chase as the game uses it (REQ-051, REQ-061): it puts the rules (chase.ts) and the
 * police cars (squad.ts) together. main.ts reports the hits of the player's car, calls step once per
 * fixed 60 Hz step and shows what comes out: the police cars, the hold, the lights and the siren.
 * The car nearest to the player catches, and the player escapes from it.
 */
import {
  boxContact,
  boxGap,
  isOver,
  resolveCarAgainstBoxes,
  type Box,
  type CarBox,
  type Flying,
  type MovingCar,
  type Velocity,
} from "../cars/collision";
import { redHatchback, type VehicleSpec } from "../car/spec";
import {
  callPolice,
  hitKey,
  NO_CHASE,
  recordHit,
  stepChase,
  type ChasePhase,
  type HitKind,
  type SceneState,
} from "./chase";
import { BUMPER_HEIGHT } from "../cars/pileup";
import type { WreckHit } from "../cars/wrecks";
import type { ParkedCar, PolicePose, PoliceView } from "./drive";
import { peopleBoxes } from "./space";
import { bodyOf, PARKED_SLOT, withParked, type Squad } from "./squad";

export interface PatrolView extends Omit<PoliceView, "boxes" | "people" | "partners"> {
  /** True in the car. A player who neither drives nor is afoot is in the airplane or in a house. */
  readonly driving: boolean;
  /** Every other car as a solid box; asked for only during a chase. */
  readonly boxes: () => PoliceView["boxes"];
  /** The people in the streets, without the player; asked for only during a chase. */
  readonly people: () => readonly { readonly x: number; readonly z: number }[];
  /** The player stands or sits at their place on foot: not in the car, not in the airplane. */
  readonly afoot: boolean;
  /** The player is in a house (REQ-065). */
  readonly hidden?: boolean;
  /** The blanket of the picnic, while it is there. */
  readonly blanket: Box | undefined;
  /** The traffic cars on their own, to measure the gap to them. */
  readonly traffic: () => readonly Box[];
  /** The arrest scene after a catch (custody.ts). */
  readonly scene?: SceneState | undefined;
}

/**
 * The patrol car of a speed check (REQ-094, checks/checks.ts). It is solid and drawn as the others, but
 * it chases nobody until a chase starts: then the squad takes it.
 */
export interface Parked {
  readonly car: PolicePose | undefined;
  /** Somebody hits it at this closing speed (m/s); true when that starts a chase. */
  ram(closing: number): boolean;
  takeCar(): ParkedCar | undefined;
}

/** A hit on the police car at this place in the list. */
export interface PoliceKnock extends WreckHit {
  readonly index: number;
}

/** From this closing speed (m/s) a hit dents a police car. */
const DENTS = 4;
/** A slower tank (m/s) is stopped by a police car as every vehicle is. */
const ROLLS = 1;
const NOBODY: readonly PolicePose[] = [];

/** `enabled` reads the choice of REQ-052 each time it counts, and `parked` the speed checks of now. */
export function createPatrol(
  squad: Pick<Squad, "step" | "begin" | "leave" | "beaten">,
  enabled: () => boolean,
  parked: () => Parked | undefined = () => undefined,
) {
  let chase = NO_CHASE;
  let places: readonly (PolicePose | undefined)[] = [];
  let poses: readonly PolicePose[] = [];
  let nearest: PolicePose | undefined;
  let gap: number | undefined;
  const parkedCar = () => parked()?.car;
  /** All that stand or drive, also the parked one. */
  const everyPlace = () => withParked(places, parkedCar());
  const away = (from: { readonly x: number; readonly z: number }) => (pose: PolicePose) =>
    Math.hypot(pose.x - from.x, pose.z - from.z);
  const show = (now: typeof places) => {
    places = now;
    poses = now.filter((pose) => pose !== undefined);
  };
  /** The poses, the nearest to a place first. */
  const nearestTo = (from: { readonly x: number; readonly z: number }) => {
    const distance = away(from);
    return [...poses].sort((a, b) => distance(a) - distance(b));
  };

  /** The hits on police cars since the last look. */
  let knocks: PoliceKnock[] = [];

  return {
    get phase(): ChasePhase {
      return chase.phase;
    },
    /** Counted hits of the last 30 s; a chase uses them up. */
    get hits(): number {
      return chase.hits.length;
    },
    /** The police car nearest to the player, or undefined while there is none. */
    get pose(): PolicePose | undefined {
      return nearest;
    },
    /** All police cars. */
    get poses(): readonly PolicePose[] {
      return poses;
    },
    /**
     * The same, but each car keeps its place in the list, also when an earlier one is gone. The parked
     * car of a speed check is here and in `boxes` too.
     */
    get places(): readonly (PolicePose | undefined)[] {
      return everyPlace();
    },
    /** All police cars, the nearest to a place first. */
    nearestTo,
    /** The bodies of the police cars, for whoever must not drive or walk through them. */
    get boxes(): (CarBox & Velocity)[] {
      return everyPlace().flatMap((pose) => (pose ? [bodyOf(pose)] : []));
    },
    /**
     * The smallest gap (m) to a traffic car in any step since the first police car came, below 0 for
     * an overlap; undefined without a police car or traffic. The browser tests read it.
     */
    get gap(): number | undefined {
      return gap;
    },
    /** The player's car must stand still. */
    get held(): boolean {
      return chase.phase === "caught";
    },
    /** The blue lights are on; they drive off without them. */
    get flashing(): boolean {
      return chase.phase === "chasing" || chase.phase === "caught";
    },
    /** The player's car hit something; see hitKey for the `id`. */
    hit(kind: HitKind, id: number, driving: boolean): void {
      chase = recordHit(chase, hitKey(kind, id), { enabled, driving });
    },
    /** REQ-094: a ticket of a speed check starts a chase at once. */
    call(): void {
      chase = callPolice(chase, enabled);
    },
    /** One fixed step of 1/60 s. */
    step(view: PatrolView): void {
      const { driving, player, longer, people, traffic, canSee, afoot, blanket, scene } = view;
      // With chases off the squad drops its cars in this step too.
      const phase = enabled() ? chase.phase : "idle";
      const idle = phase === "idle";
      // The model keeps the dents of a car whose place is never empty, so the squad takes it here.
      const first = phase === "chasing" ? parked()?.takeCar() : undefined;
      if (first) squad.begin(first);
      const soft = () => [
        ...peopleBoxes(afoot ? [...people(), player] : people()),
        ...(blanket ? [{ ...blanket, speed: 0 }] : []),
      ];
      show(
        squad.step(phase, {
          player,
          longer,
          boxes: idle ? [] : view.boxes(),
          people: idle ? [] : soft(),
          canSee,
        }),
      );
      [nearest] = nearestTo(player);
      const flying = !driving && !afoot;
      chase = stepChase(chase, {
        enabled,
        driving,
        flying,
        hidden: view.hidden,
        player,
        longer,
        police: nearest,
        beaten: squad.beaten,
        scene,
      });
      const bodies = poses.map(bodyOf);
      if (bodies.length === 0) {
        gap = undefined;
        return;
      }
      for (const car of traffic()) {
        for (const body of bodies) gap = Math.min(gap ?? Infinity, boxGap(body, car));
      }
    },
    /**
     * How far the siren is from a listener, who may fly; undefined while it is off. Only the nearest
     * car is heard, so more cars are not louder.
     */
    distance(ear: {
      readonly x: number;
      readonly z: number;
      readonly height?: number;
    }): number | undefined {
      const [pose] = nearestTo(ear);
      if (chase.phase !== "chasing" || !pose) return undefined;
      return Math.hypot(away(ear)(pose), ear.height ?? 0);
    },
    /**
     * REQ-082: a tank that rolls takes the police cars that it touches out of the chase, but not
     * while the police hold the player. Returns where they were: they are wrecks from now on.
     */
    rollOver(
      tank: MovingCar & Flying,
      { length, width }: Pick<VehicleSpec, "length" | "width">,
    ): readonly PolicePose[] {
      if (chase.phase === "caught" || Math.abs(tank.speed) < ROLLS) return NOBODY;
      const waits = parkedCar();
      if (!waits && places.every((pose) => pose === undefined)) return NOBODY;
      const hull = { ...tank, halfLength: length / 2, halfWidth: width / 2 };
      const rollsOver = (pose: PolicePose) =>
        !isOver(tank, bodyOf(pose)) && boxContact(hull, bodyOf(pose)) !== undefined;
      const taken: PolicePose[] = [];
      if (waits && rollsOver(waits)) {
        taken.push(waits);
        parked()?.takeCar();
        chase = callPolice(chase, enabled);
      }
      const left = places.map((pose, index) => {
        if (!pose || !rollsOver(pose)) return pose;
        taken.push(pose);
        squad.leave(index);
        return undefined;
      });
      if (taken.length === 0) return taken;
      show(left);
      [nearest] = nearestTo(tank);
      return taken;
    },
    /** The player's car moved out of the police cars, or undefined when they do not touch. */
    stopCar<T extends MovingCar & Flying>(
      car: T,
      { length, width }: Pick<VehicleSpec, "length" | "width"> = redHatchback,
    ): T | undefined {
      const solid = everyPlace().flatMap((pose, index) =>
        pose && !isOver(car, bodyOf(pose)) ? [{ ...bodyOf(pose), index, y: pose.y }] : [],
      );
      const result = resolveCarAgainstBoxes(car, solid, length / 2, width / 2);
      const { car: freed, hit, impact: speed, normal, point } = result;
      const target = solid[hit];
      if (!target) return undefined;
      if (target.index === PARKED_SLOT && parked()?.ram(speed)) chase = callPolice(chase, enabled);
      if (point && speed >= DENTS) {
        const [x, z] = point;
        // The push goes away from the player's car; 0 - n keeps a zero positive.
        const dent = [0 - normal[0], 0, 0 - normal[1]] as const;
        knocks.push({ index: target.index, x, y: target.y + BUMPER_HEIGHT, z, dent, speed });
      }
      return freed;
    },
    /** REQ-082: the hits of the player's car since the last call, for the dents of the police cars. */
    takeKnocks(): readonly PoliceKnock[] {
      const taken = knocks;
      if (taken.length > 0) knocks = [];
      return taken;
    },
  };
}

export type Patrol = ReturnType<typeof createPatrol>;
