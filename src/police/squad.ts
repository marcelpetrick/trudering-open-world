// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police cars of one chase (REQ-061): two at first, a third and a fourth while the player gets
 * away, and up to ten when the player rams police cars. Each has a driver of its own (drive.ts). They
 * share the lanes, the way to the player and the search for a way off the lane, so more cars cost
 * little more than one. No car drives through another one. Pure.
 *
 * There are ten slots. A car comes only into an empty one, so there are never more than ten. A car that
 * the player has rammed too hard leaves its slot as a wreck, or stands dead in it while there is no room
 * for a wreck, until nobody looks.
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

/**
 * REQ-104: the police cars of the city that belong to the cases of other players. The ten slots are
 * those of the city, so a slot has a car of one case at most.
 */
export interface Others {
  /** Their cars, and one that is parked at a speed check, before anybody moves in this step. */
  readonly cars: readonly PolicePose[];
  /** One of them has this slot now. */
  readonly taken: (slot: number) => boolean;
  /** So many cars this case may have. */
  readonly share: number;
  /** The slot where this case begins to look for an empty one: each case has another one. */
  readonly first: number;
  /** While this player is the worse of two, at least so many cars come after them; 0 for no such rule. */
  readonly least: number;
}

const drivesOn = (pose: PolicePose | undefined): pose is PolicePose =>
  pose !== undefined && !pose.dead;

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
  /** The slots with a dead car, and for how many steps nobody has seen it. */
  const dead = new Map<number, number>();
  let wanted = 0;
  /** The patrol car of a speed check is the first car of this chase, in place of that of slot 0. */
  let parkedCame = false;
  const isDue = ({ after }: SquadCar) => chasing > steps(after);

  /** The empty slot that gets a car now, whatever time it has of its own; -1 for none. */
  function calledSlot(others: Others | undefined): number {
    const chasers = poses.filter(drivesOn).length;
    if (chasers >= wanted || chasing < nextAt) return -1;
    if (!others) return poses.indexOf(undefined);
    const { taken, share, first } = others;
    // A dead car has a slot too.
    if (poses.filter(Boolean).length >= share) return -1;
    const order = poses.map((_, i) => (first + i) % POLICE.most);
    return order.find((slot) => !poses[slot] && !taken(slot)) ?? -1;
  }

  /** The slot of a car beyond the share, which goes while nobody sees it; -1 for none. */
  function spareSlot({ share }: Others, canSee: PoliceView["canSee"], waits?: number): number {
    if (poses.filter(Boolean).length <= share) return -1;
    return poses.findLastIndex(
      (pose, slot) => drivesOn(pose) && slot !== waits && !canSee(pose.x, pose.z),
    );
  }

  /** The dead car in a slot, until nobody has looked at it for a while. */
  function rest(slot: number, canSee: PoliceView["canSee"]): PolicePose | undefined {
    const pose = poses[slot] as PolicePose;
    const unseen = canSee(pose.x, pose.z) ? 0 : (dead.get(slot) as number) + 1;
    dead.set(slot, unseen);
    if (unseen < steps(POLICE.deadTime)) return pose;
    dead.delete(slot);
    return undefined;
  }

  /** A slot has something else in it, or nothing; the next car waits a little. */
  function change(slot: number, now: PolicePose | undefined): void {
    nextAt = chasing + steps(POLICE.replaceAfter);
    poses = poses.map((pose, other) => (other === slot ? now : pose));
  }

  return {
    /**
     * One fixed step in a phase of the chase. Each car keeps its slot in the list. `incidents` is how
     * often the player has rammed a police car in this chase, and the car in the slot `waits` stands
     * for its officer (REQ-095). `others` is there while other players have cases too (REQ-104).
     */
    step(
      phase: ChasePhase,
      view: Omit<PoliceView, "partners">,
      incidents = 0,
      waits?: number,
      others?: Others,
    ): readonly (PolicePose | undefined)[] {
      // A chase is over without a car that drives, also while the player still looks at a dead one.
      const over = phase === "idle" || (phase === "leaving" && !poses.some(drivesOn));
      if (phase === "idle") dead.clear();
      if (over) {
        chasing = nextAt = 0;
        parkedCame = false;
      } else if (phase === "chasing") chasing += 1;
      const least = phase === "chasing" ? (others?.least ?? 0) : 0;
      wanted = Math.min(
        others?.share ?? POLICE.most,
        Math.max(least, wantedCars(slots.filter(isDue).length, phase === "idle" ? 0 : incidents)),
      );
      // The first cars for the worse one come as those by time, only sooner. A crowd begins after them:
      // its cars come only where nobody looks, so the first one could wait for ever.
      const crowded =
        incidents > 0 || (least > 0 && poses.filter(drivesOn).length >= POLICE.cars.length);
      office.crowd(crowded);
      // A dead car can stand in the slot of the first car, or one of another case, so another empty
      // slot gets it.
      const calls = crowded || dead.size > 0 || others !== undefined;
      const called = calls ? calledSlot(others) : -1;
      const spare = others ? spareSlot(others, view.canSee, waits) : -1;
      const next = [...poses];
      // The others get round a dead car as round every car that stands; behind partners they queue.
      const all = others ? [...poses, ...others.cars] : poses;
      const stands = all.flatMap((pose) => (pose?.dead ? [bodyOf(pose)] : []));
      const beside = others?.cars.filter(drivesOn).map(bodyOf) ?? [];
      const boxes = stands.length > 0 ? [...view.boxes, ...stands] : view.boxes;
      drivers.forEach((driver, index) => {
        const lies = dead.has(index);
        const comes = calls
          ? index === called
          : !(parkedCame && index === 0) &&
            isDue(slots[index] as SquadCar) &&
            chasing >= nextAt &&
            // Others came while dead cars had these slots.
            next.filter(drivesOn).length < wanted;
        const drives = !lies && index !== spare && (poses[index] !== undefined || comes);
        const partners = next.flatMap((pose, other) =>
          pose && !pose.dead && other !== index ? [bodyOf(pose)] : [],
        );
        partners.push(...beside);
        // A car stands as while the police hold the player.
        const task = index === waits ? "caught" : phase;
        const pose = driver.step(drives ? task : "idle", { ...view, boxes, partners });
        next[index] = lies ? rest(index, view.canSee) : pose;
      });
      if (next[called]) nextAt = chasing + steps(POLICE.dispatchGap);
      poses = next;
      return poses;
    },
    /** REQ-094: the patrol car of a speed check is the first one of the chase that starts now. */
    begin(car: ParkedCar): void {
      dead.delete(PARKED_SLOT);
      drivers[PARKED_SLOT]?.begin(car);
      poses = poses.map((pose, slot) => (slot === PARKED_SLOT ? car.pose : pose));
      parkedCame = true;
    },
    /** This car is a wreck from now on (REQ-082). Another one comes for it. */
    leave(slot: number): void {
      dead.delete(slot);
      change(slot, undefined);
    },
    /** This car cannot go on, and there is no room for a wreck: it stands dead where it is. */
    stall(slot: number): void {
      const pose = poses[slot];
      if (!pose || dead.has(slot)) return;
      const { x, y, z, heading } = pose;
      dead.set(slot, 0);
      change(slot, { x, y, z, heading, speed: 0, dead: true });
    },
    /** How many cars this chase wants now. */
    get wanted(): number {
      return wanted;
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
