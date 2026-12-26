// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police cars of one chase (REQ-061): two at first, a third and a fourth while the player gets
 * away. Each has a driver of its own (drive.ts). They share the lanes, the way to the player and
 * the search for a way off the lane, so four cars cost little more than one. No car drives through
 * another one. Pure.
 */
import type { ChasePhase } from "./chase";
import {
  createPoliceDriver,
  createPoliceOffice,
  HALF_LENGTH,
  HEIGHT,
  HALF_WIDTH,
  type PolicePose,
  type PoliceView,
  type PoliceWorld,
} from "./drive";
import { POLICE, steps } from "./rules";

/** The body of a police car, for whoever must not drive or walk through it. */
export const bodyOf = ({ x, z, heading, speed }: PolicePose) => ({
  x,
  z,
  heading,
  speed,
  halfLength: HALF_LENGTH,
  halfWidth: HALF_WIDTH,
  height: HEIGHT,
});

export function createSquad(world: PoliceWorld, cars: readonly SquadCar[] = POLICE.cars) {
  const office = createPoliceOffice(world.graph);
  const drivers = cars.map(({ maxSpeed }) => createPoliceDriver(world, office, maxSpeed));
  let poses: (PolicePose | undefined)[] = cars.map(() => undefined);
  /** Steps of this chase so far. */
  let chasing = 0;
  /** The cars that a tank has pressed in this chase (REQ-082). */
  const pressed = new Set<number>();

  return {
    /** One fixed step in a phase of the chase. Each car keeps its place in the list. */
    step(
      phase: ChasePhase,
      view: Omit<PoliceView, "partners">,
    ): readonly (PolicePose | undefined)[] {
      if (phase === "idle") {
        chasing = 0;
        pressed.clear();
      } else if (phase === "chasing") chasing += 1;
      const next = [...poses];
      drivers.forEach((driver, index) => {
        const waits = pressed.has(index) || chasing <= steps((cars[index] as SquadCar).after);
        const partners = next.flatMap((pose, other) =>
          pose && other !== index ? [bodyOf(pose)] : [],
        );
        next[index] = driver.step(waits ? "idle" : phase, { ...view, partners });
      });
      poses = next;
      return poses;
    },
    /** A tank rolls over this car: it is out until the next chase. */
    leave(index: number): void {
      pressed.add(index);
      poses = poses.map((pose, other) => (other === index ? undefined : pose));
    },
    /** All the cars are out. */
    get beaten(): boolean {
      return pressed.size === cars.length;
    },
    /** A short trial chase while the game loads, see warmUp in drive.ts. */
    warmUp(player: { readonly x: number; readonly z: number }): void {
      createPoliceDriver(world).warmUp(player);
    },
  };
}

/** When a car of the squad comes, in seconds after the start, and its top speed in m/s. */
export interface SquadCar {
  readonly after: number;
  readonly maxSpeed: number;
}

export type Squad = ReturnType<typeof createSquad>;
