// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police cars of one chase (REQ-061): two at first, a third and a fourth while the player gets
 * away, and up to ten when the player rams police cars. Each has a driver of its own (drive.ts). They
 * share the lanes, the way to the player and the search for a way off the lane, so more cars cost
 * little more than one. No car drives through another one. Pure.
 *
 * There are ten slots. A car comes only into an empty one, so there are never more than ten.
 * The game does not count `incidents` yet (REQ-061), so its chases have the four cars by time.
 */
import type { ChasePhase } from "./chase";
import {
  createPoliceDriver,
  createPoliceOffice,
  HALF_LENGTH,
  HEIGHT,
  HALF_WIDTH,
  type ParkedCar,
  type PolicePose,
  type PoliceView,
  type PoliceWorld,
} from "./drive";
import { POLICE, steps, wantedCars } from "./rules";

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

/** The slot of the patrol car of a speed check (REQ-094): the last one to be called. */
export const PARKED_SLOT = POLICE.most - 1;

/** The police cars to draw: those of the chase, and the parked one until its place drives. */
export function withParked(
  places: readonly (PolicePose | undefined)[],
  parked: PolicePose | undefined,
): readonly (PolicePose | undefined)[] {
  if (!parked) return places;
  return Array.from(
    { length: POLICE.most },
    (_, slot) => places[slot] ?? (slot === PARKED_SLOT ? parked : undefined),
  );
}

/** A slot that has no time of its own: only rammed police cars fill it. */
const CALLED: SquadCar = { after: Infinity, maxSpeed: POLICE.maxSpeed };

export function createSquad(world: PoliceWorld, cars: readonly SquadCar[] = POLICE.cars) {
  const office = createPoliceOffice(world.graph);
  const slots = Array.from({ length: POLICE.most }, (_, index) => cars[index] ?? CALLED);
  const drivers = slots.map(({ maxSpeed }) => createPoliceDriver(world, office, maxSpeed));
  let poses: (PolicePose | undefined)[] = slots.map(() => undefined);
  /** Steps of this chase so far. */
  let chasing = 0;
  /** No further car is called before this step of the chase. */
  let nextAt = 0;
  /** The cars that a tank has pressed in this chase (REQ-082). */
  const pressed = new Set<number>();
  /** The patrol car of a speed check is the first car of this chase, in place of that of slot 0. */
  let parkedCame = false;
  const isDue = ({ after }: SquadCar) => chasing > steps(after);

  /** The empty slot that gets a car now, once the player has rammed police cars; -1 for none. */
  function calledSlot(incidents: number): number {
    const wanted = wantedCars(slots.filter(isDue).length, incidents);
    const filled = poses.filter((pose) => pose !== undefined).length;
    return filled < wanted && chasing >= nextAt ? poses.indexOf(undefined) : -1;
  }

  return {
    /**
     * One fixed step in a phase of the chase. Each car keeps its slot in the list. `incidents` is how
     * often the player has rammed a police car in this chase.
     */
    step(
      phase: ChasePhase,
      view: Omit<PoliceView, "partners">,
      incidents = 0,
    ): readonly (PolicePose | undefined)[] {
      if (phase === "idle") {
        chasing = nextAt = 0;
        parkedCame = false;
        pressed.clear();
      } else if (phase === "chasing") chasing += 1;
      const crowded = incidents > 0;
      office.crowd(crowded);
      const called = crowded ? calledSlot(incidents) : -1;
      const next = [...poses];
      drivers.forEach((driver, index) => {
        const comes = crowded
          ? index === called
          : !pressed.has(index) && !(parkedCame && index === 0) && isDue(slots[index] as SquadCar);
        const drives = poses[index] !== undefined || comes;
        const partners = next.flatMap((pose, other) =>
          pose && other !== index ? [bodyOf(pose)] : [],
        );
        next[index] = driver.step(drives ? phase : "idle", { ...view, partners });
      });
      if (next[called]) nextAt = chasing + steps(POLICE.dispatchGap);
      poses = next;
      return poses;
    },
    /** REQ-094: the patrol car of a speed check is the first one of the chase that starts now. */
    begin(car: ParkedCar): void {
      drivers[PARKED_SLOT]?.begin(car);
      poses = poses.map((pose, slot) => (slot === PARKED_SLOT ? car.pose : pose));
      parkedCame = true;
    },
    /** A tank rolls over this car: it is out until the next chase, or until another one is called. */
    leave(index: number): void {
      pressed.add(parkedCame && index === PARKED_SLOT ? 0 : index);
      nextAt = chasing + steps(POLICE.replaceAfter);
      poses = poses.map((pose, other) => (other === index ? undefined : pose));
    },
    /** All the cars are out, and no other one is called. */
    get beaten(): boolean {
      return !office.crowded && pressed.size === cars.length;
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
