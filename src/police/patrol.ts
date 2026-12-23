// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police chase as the game uses it (REQ-051): it puts the rules (chase.ts) and the driver
 * (drive.ts) together. main.ts reports the hits of the player's car, calls step once per fixed
 * 60 Hz step and shows what comes out: the police car, the hold, the lights and the siren.
 */
import {
  boxGap,
  circleOutOfBox,
  resolveCarAgainstBoxes,
  type Box,
  type MovingCar,
  type Velocity,
} from "../npc/collision";
import { redHatchback, type VehicleSpec } from "../car/spec";
import { hitKey, NO_CHASE, recordHit, stepChase, type ChasePhase, type HitKind } from "./chase";
import {
  HALF_LENGTH,
  HALF_WIDTH,
  type PoliceDriver,
  type PolicePose,
  type PoliceView,
} from "./drive";
import { peopleBoxes } from "./space";

export interface PatrolView extends Omit<PoliceView, "boxes" | "people"> {
  /** True in the car. A player who neither drives nor is afoot sits in the airplane. */
  readonly driving: boolean;
  /** Every other car as a solid box; asked for only during a chase. */
  readonly boxes: () => PoliceView["boxes"];
  /** The people in the streets, without the player; asked for only during a chase. */
  readonly people: () => readonly { readonly x: number; readonly z: number }[];
  /** The player stands or sits at their place on foot: not in the car, not in the airplane. */
  readonly afoot: boolean;
  /** The blanket of the picnic, while it is there. */
  readonly blanket: Box | undefined;
  /** The traffic cars on their own, to measure the gap to them. */
  readonly traffic: () => readonly Box[];
}

/** The unit [x, z] a car moves in: along its heading, or against it in reverse. */
export function travelOf({ heading, speed }: Pick<MovingCar, "heading" | "speed">) {
  const forward = speed < 0 ? -1 : 1;
  return [forward * Math.sin(heading), forward * Math.cos(heading)] as const;
}

/** `enabled` reads the choice of REQ-052 each time it counts. */
export function createPatrol(driver: Pick<PoliceDriver, "step">, enabled: () => boolean) {
  let chase = NO_CHASE;
  let pose: PolicePose | undefined;
  let gap: number | undefined;
  const box = (): (Box & Velocity) | undefined =>
    pose && {
      x: pose.x,
      z: pose.z,
      heading: pose.heading,
      speed: pose.speed,
      halfLength: HALF_LENGTH,
      halfWidth: HALF_WIDTH,
    };

  return {
    get phase(): ChasePhase {
      return chase.phase;
    },
    /** Counted hits of the last 30 s; a chase uses them up. */
    get hits(): number {
      return chase.hits.length;
    },
    /** The police car, or undefined while there is none. */
    get pose(): PolicePose | undefined {
      return pose;
    },
    /** The body of the police car, for whoever must not drive or walk through it. */
    get box() {
      return box();
    },
    /**
     * The smallest gap (m) to a traffic car in any step since the police car came, below 0 for
     * an overlap; undefined without a police car or traffic. The browser tests read it.
     */
    get gap(): number | undefined {
      return gap;
    },
    /** The player's car must stand still. */
    get held(): boolean {
      return chase.phase === "caught";
    },
    /** The blue lights are on; it drives off without them. */
    get flashing(): boolean {
      return chase.phase === "chasing" || chase.phase === "caught";
    },
    /** The player's car hit something; see hitKey for the `id`. */
    hit(kind: HitKind, id: number, driving: boolean): void {
      chase = recordHit(chase, hitKey(kind, id), { enabled, driving });
    },
    /** One fixed step of 1/60 s. */
    step(view: PatrolView): void {
      const { driving, player, longer, boxes, people, traffic, canSee, afoot, blanket } = view;
      // With chases off the driver drops its car in this step too.
      const phase = enabled() ? chase.phase : "idle";
      const idle = phase === "idle";
      const soft = () => [
        ...peopleBoxes(afoot ? [...people(), player] : people()),
        ...(blanket ? [{ ...blanket, speed: 0 }] : []),
      ];
      pose = driver.step(phase, {
        player,
        longer,
        boxes: idle ? [] : boxes(),
        people: idle ? [] : soft(),
        canSee,
      });
      const flying = !driving && !afoot;
      chase = stepChase(chase, { enabled, driving, flying, player, longer, police: pose });
      const body = box();
      if (!body) gap = undefined;
      else for (const car of traffic()) gap = Math.min(gap ?? Infinity, boxGap(body, car));
    },
    /** How far the siren is from a listener, who may fly; undefined while it is off. */
    distance(ear: {
      readonly x: number;
      readonly z: number;
      readonly height?: number;
    }): number | undefined {
      if (chase.phase !== "chasing" || !pose) return undefined;
      return Math.hypot(pose.x - ear.x, pose.z - ear.z, ear.height ?? 0);
    },
    /** The player's car moved out of the police car, or undefined when they do not touch. */
    stopCar<T extends MovingCar>(
      car: T,
      { length, width }: Pick<VehicleSpec, "length" | "width"> = redHatchback,
    ): T | undefined {
      const body = box();
      if (!body) return undefined;
      const { car: freed, hit } = resolveCarAgainstBoxes(car, [body], length / 2, width / 2);
      return hit < 0 ? undefined : freed;
    },
    /** The walker moved out of the police car, or undefined when they do not touch. */
    stopWalker(x: number, z: number, radius: number): { x: number; z: number } | undefined {
      const body = box();
      return body && circleOutOfBox(x, z, radius, body);
    },
  };
}

export type Patrol = ReturnType<typeof createPatrol>;
