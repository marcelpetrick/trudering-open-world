// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police chase as the game uses it (REQ-051, REQ-061): it puts the rules (chase.ts) and the
 * police cars (squad.ts) together. main.ts reports the hits of the player's car, calls step once per
 * fixed 60 Hz step and shows what comes out: the police cars, the hold, the lights and the siren.
 * The car nearest to the player catches, and the player escapes from it.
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
import {
  hitKey,
  NO_CHASE,
  recordHit,
  stepChase,
  type ChasePhase,
  type HitKind,
  type SceneState,
} from "./chase";
import type { PolicePose, PoliceView } from "./drive";
import { peopleBoxes } from "./space";
import { bodyOf, type Squad } from "./squad";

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

/** The unit [x, z] a car moves in: along its heading, or against it in reverse. */
export function travelOf({ heading, speed }: Pick<MovingCar, "heading" | "speed">) {
  const forward = speed < 0 ? -1 : 1;
  return [forward * Math.sin(heading), forward * Math.cos(heading)] as const;
}

/** `enabled` reads the choice of REQ-052 each time it counts. */
export function createPatrol(squad: Pick<Squad, "step">, enabled: () => boolean) {
  let chase = NO_CHASE;
  let poses: readonly PolicePose[] = [];
  let nearest: PolicePose | undefined;
  let gap: number | undefined;
  const boxes = (): (Box & Velocity)[] => poses.map(bodyOf);
  const away = (from: { readonly x: number; readonly z: number }) => (pose: PolicePose) =>
    Math.hypot(pose.x - from.x, pose.z - from.z);
  /** The poses, the nearest to a place first. */
  const nearestTo = (from: { readonly x: number; readonly z: number }) => {
    const distance = away(from);
    return [...poses].sort((a, b) => distance(a) - distance(b));
  };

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
    /** The same, the nearest to a place first. */
    nearestTo,
    /** The bodies of the police cars, for whoever must not drive or walk through them. */
    get boxes() {
      return boxes();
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
    /** One fixed step of 1/60 s. */
    step(view: PatrolView): void {
      const { driving, player, longer, people, traffic, canSee, afoot, blanket, scene } = view;
      // With chases off the squad drops its cars in this step too.
      const phase = enabled() ? chase.phase : "idle";
      const idle = phase === "idle";
      const soft = () => [
        ...peopleBoxes(afoot ? [...people(), player] : people()),
        ...(blanket ? [{ ...blanket, speed: 0 }] : []),
      ];
      const seen = squad.step(phase, {
        player,
        longer,
        boxes: idle ? [] : view.boxes(),
        people: idle ? [] : soft(),
        canSee,
      });
      poses = seen.filter((pose) => pose !== undefined);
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
        scene,
      });
      const bodies = boxes();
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
    /** The player's car moved out of the police cars, or undefined when they do not touch. */
    stopCar<T extends MovingCar>(
      car: T,
      { length, width }: Pick<VehicleSpec, "length" | "width"> = redHatchback,
    ): T | undefined {
      const { car: freed, hit } = resolveCarAgainstBoxes(car, boxes(), length / 2, width / 2);
      return hit < 0 ? undefined : freed;
    },
    /** The walker moved out of the police cars, or undefined when they do not touch. */
    stopWalker(x: number, z: number, radius: number): { x: number; z: number } | undefined {
      let place: { x: number; z: number } | undefined;
      for (const body of boxes()) {
        const from = place ?? { x, z };
        place = circleOutOfBox(from.x, from.z, radius, body) ?? place;
      }
      return place;
    },
  };
}

export type Patrol = ReturnType<typeof createPatrol>;
