// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police chase as the game uses it (REQ-051, REQ-061): it puts the rules (chase.ts) and the
 * police cars (squad.ts) together. main.ts reports the hits of the player's car, calls step once per
 * fixed 60 Hz step and shows what comes out: the police cars, the hold, the lights and the siren.
 * The car nearest to the player catches, and the player escapes from it. A police car that the player
 * rams calls more of them (incidents.ts), and one that is done for goes to the pile-up.
 */
import {
  boxContact,
  boxGap,
  isOver,
  resolveCarAgainstBoxes,
  travelOf,
  type Box,
  type CarBox,
  type Flying,
  type MovingCar,
  type Velocity,
} from "../cars/collision";
import { redHatchback, type VehicleSpec } from "../car/spec";
import {
  callPolice,
  endChase,
  hitKey,
  NO_CHASE,
  recordHit,
  recordIncident,
  stepChase,
  type ChasePhase,
  type ChaseView,
  type HitKind,
  type SceneState,
} from "./chase";
import { BUMPER_HEIGHT } from "../cars/pileup";
import type { WreckHit } from "../cars/wrecks";
import type { ParkedCar, PolicePose, PoliceView } from "./drive";
import { createIncidents } from "./incidents";
import { createRecord, type Deed, type PoliceRecord } from "./record";
import { POLICE, steps } from "./rules";
import { bodyOf, withParked, type Others } from "./slots";
import { peopleBoxes } from "./space";
import type { Squad } from "./squad";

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
  /** The officer at a tank (REQ-095): what they do to the chase, and which car waits for them. */
  readonly grab?: ChaseView["grab"];
  readonly waits?: number | undefined;
  /** REQ-104: what other players have of the police; undefined while they have nothing. */
  readonly others?: Others | undefined;
}

/** REQ-104: the police cars that this case does not own: they are solid, and can be rammed. */
export interface Fellows {
  /** By their slots, now; empty without any. */
  readonly places: () => readonly (PolicePose | undefined)[];
  /** This one cannot go on, as `lose` below. */
  readonly lose: (slot: number, pose: PolicePose) => boolean;
}
const ALONE: Fellows = { places: () => [], lose: () => false };

/**
 * The patrol car of a speed check (REQ-094, checks/checks.ts). It is solid and drawn as the others, but
 * it chases nobody until a chase starts: then the squad takes it.
 */
export interface Parked {
  readonly car: PolicePose | undefined;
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

/** Where a player hears from. */
export interface Ear {
  readonly x: number;
  readonly z: number;
  readonly height?: number;
}

export interface ChaseSquad extends Pick<Squad, "step" | "begin" | "leave" | "stall" | "wanted"> {
  /** False while the code of the cars has not loaded (lateSquad.ts): nobody can drive yet. */
  readonly ready?: boolean | undefined;
}

/**
 * `enabled` reads the choice of REQ-052 each time it counts, and `parked` the speed checks of now.
 * `wreck` makes a wreck of a police car (REQ-039), or says false without room for one more. `fellows`
 * are the police cars after other players, and `record` is what the player has done (REQ-104).
 */
export function createPatrol(
  squad: ChaseSquad,
  enabled: () => boolean,
  parked: () => Parked | undefined = () => undefined,
  wreck: (pose: PolicePose) => boolean = () => false,
  fellows: Fellows = ALONE,
  record: PoliceRecord = createRecord(),
) {
  let chase = NO_CHASE;
  const incidents = createIncidents();
  let clock = 0;
  /** Until this step the player reads that more police cars come. */
  let moreUntil = 0;
  let places: readonly (PolicePose | undefined)[] = [];
  let poses: readonly PolicePose[] = [];
  let nearest: PolicePose | undefined;
  let gap: number | undefined;
  /** So many cars this case may have. */
  let share: number = POLICE.most;
  const parkedCar = () => parked()?.car;
  /** REQ-104: the player has done this. While chases are off nobody writes it down. */
  const note = (deed: Deed, key?: string) => {
    if (enabled()) record.count(deed, key);
  };
  /** All that stand or drive, also the parked one and those after other players. */
  const everyPlace = () => {
    const own = withParked(places, parkedCar());
    const theirs = fellows.places();
    return theirs.length === 0
      ? own
      : Array.from({ length: POLICE.most }, (_, slot) => own[slot] ?? theirs[slot]);
  };
  const away = (from: { readonly x: number; readonly z: number }) => (pose: PolicePose) =>
    Math.hypot(pose.x - from.x, pose.z - from.z);
  const show = (now: typeof places) => {
    places = now;
    poses = now.filter((pose) => pose !== undefined);
  };
  /** The poses of those that chase, the nearest to a place first. */
  const nearestTo = (from: { readonly x: number; readonly z: number }) => {
    const distance = away(from);
    return poses.filter(({ dead }) => !dead).sort((a, b) => distance(a) - distance(b));
  };

  /** The player has hit a police car, with this speed of their own towards it; true for an incident. */
  function rams(slot: number, closing: number, own: number): boolean {
    if (!enabled() || !chase.driving || !incidents.touch(slot, closing, own)) return false;
    const calls = chase.phase === "chasing" && squad.wanted < share;
    if (calls) moreUntil = clock + steps(POLICE.noticeTime);
    chase = recordIncident(chase);
    note("ram");
    return true;
  }

  /** The player ends a police car, also one that is after somebody else; a dead one had its end before. */
  function finish(slot: number, pose: PolicePose): boolean {
    if (!pose.dead) note("wreck", `police:${slot}`);
    return giveUp(slot, pose);
  }

  /** A police car that cannot go on is a wreck. Without room for one it stands dead: then false. */
  function giveUp(slot: number, pose: PolicePose): boolean {
    const waits = pose === parkedCar();
    if (!waits && pose !== places[slot]) return fellows.lose(slot, pose);
    if (!wreck(pose)) {
      // The parked car drives off first; the next contact ends it.
      if (!waits) squad.stall(slot);
      return false;
    }
    if (waits) parked()?.takeCar();
    else squad.leave(slot);
    show(places.map((one, other) => (other === slot ? undefined : one)));
    [nearest] = nearestTo(pose);
    return true;
  }

  /** A hit of the player on a car. True when it has left the chase. A dead one needs no speed limit. */
  function strike(slot: number, pose: PolicePose, closing: number, own: number): boolean {
    const ends = pose.dead
      ? closing >= POLICE.ramClosing
      : rams(slot, closing, own) && incidents.isDone(slot);
    return ends && finish(slot, pose);
  }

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
    /** REQ-104: how much the player has done since the last arrest (record.ts). */
    get points(): number {
      return record.points;
    },
    /** The police car nearest to the player, or undefined while there is none. */
    get pose(): PolicePose | undefined {
      return nearest;
    },
    /** All police cars, also dead ones. */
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
    /** The same without the parked one and without those after other players. */
    get own(): readonly (PolicePose | undefined)[] {
      return places;
    },
    /** The same with the parked one: those whose officer can be sent to this player. */
    get staffed(): readonly (PolicePose | undefined)[] {
      return withParked(places, parkedCar());
    },
    /** REQ-104: another player has ended this car. True when it has left the chase. */
    lose: giveUp,
    /** REQ-104: the player has left the game: the cars drive off. */
    end(): void {
      chase = endChase(chase);
    },
    /** All that chase, the nearest to a place first. */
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
    /** How often the player has rammed a police car in this chase, and how many cars it wants. */
    get incidents(): number {
      return incidents.count;
    },
    get wanted(): number {
      return squad.wanted;
    },
    /** The player reads that more police cars come. */
    get more(): boolean {
      return chase.phase === "chasing" && clock < moreUntil;
    },
    /** The player's car hit something; see hitKey for the `id`. */
    hit(kind: HitKind, id: number, driving: boolean): void {
      const key = hitKey(kind, id);
      // A chase needs no more hits (recordHit), and the record goes on until the catch.
      if (key && driving && chase.phase !== "caught")
        note(kind === "camera" ? "camera" : "hit", key);
      chase = recordHit(chase, key, { enabled, driving });
    },
    /**
     * REQ-098: the police cars that stand and have nobody in them, with their places in the list: the
     * parked one of a speed check, and the one whose officer (`out`) is on foot.
     */
    empty(
      out: number | undefined,
    ): readonly { readonly slot: number; readonly pose: PolicePose }[] {
      if (chase.phase === "caught") return [];
      const own = parkedCar();
      return everyPlace().flatMap((pose, slot) => {
        const stands = pose && !pose.dead && Math.abs(pose.speed) < POLICE.standing;
        return stands && (pose === own || slot === out) ? [{ slot, pose }] : [];
      });
    },
    /** REQ-098: the player drives off with this police car. */
    takeAway(slot: number): void {
      // The player has just found it in `empty`, in the same step.
      const pose = everyPlace()[slot] as PolicePose;
      if (pose === parkedCar()) parked()?.takeCar();
      else squad.leave(slot);
      incidents.clear(slot);
      show(places.map((one, other) => (other === slot ? undefined : one)));
      [nearest] = nearestTo(pose);
    },
    /** REQ-098: an officer sees the player take a car: a chase starts, also while they drive off. */
    alarm(): void {
      if (enabled()) chase = recordIncident(chase);
      note("theft");
    },
    /** REQ-094: a ticket of a speed check starts a chase at once. */
    call(): void {
      chase = callPolice(chase, enabled);
      note("ticket");
    },
    /** One fixed step of 1/60 s. */
    step(view: PatrolView): void {
      const { driving, player, longer, people, traffic, canSee, afoot, blanket, scene } = view;
      share = view.others?.share ?? POLICE.most;
      // With chases off the squad drops its cars in this step too.
      const phase = enabled() ? chase.phase : "idle";
      const idle = phase === "idle";
      // After a chase a dead car stays until nobody looks. On "idle" the squad drops it at once.
      const rests = idle && enabled() && poses.length > 0;
      clock += 1;
      incidents.step();
      record.step();
      if (idle) incidents.reset();
      // The model keeps the dents of a car whose place is never empty, so the squad takes it here.
      // Until somebody can drive it, it stays at its speed check.
      const takes = phase === "chasing" && squad.ready !== false;
      const first = takes ? parked()?.takeCar() : undefined;
      if (first) squad.begin(first);
      const soft = () => [
        ...peopleBoxes(afoot ? [...people(), player] : people()),
        ...(blanket ? [{ ...blanket, speed: 0 }] : []),
      ];
      show(
        squad.step(
          rests ? "leaving" : phase,
          {
            player,
            longer,
            boxes: idle ? [] : view.boxes(),
            people: idle ? [] : soft(),
            canSee,
          },
          incidents.count,
          view.waits,
          view.others,
        ),
      );
      const theirs = fellows.places();
      places.forEach((pose, slot) => {
        if (!(pose ?? theirs[slot])) incidents.clear(slot);
      });
      [nearest] = nearestTo(player);
      const flying = !driving && !afoot;
      const held = chase.phase === "caught";
      chase = stepChase(chase, {
        enabled,
        driving,
        flying,
        hidden: view.hidden,
        player,
        longer,
        // A dead car is no police car any more: the next chase can start while it still stands there.
        police: nearest,
        scene,
        grab: view.grab,
      });
      // Who was caught begins anew: the next police car that they ram counts as the first (REQ-061).
      if (held && chase.phase !== "caught") {
        incidents.reset();
        record.clear();
      }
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
     * How far the sirens are from the nearest listener, who may fly; none while they are off. Only the
     * two nearest cars are heard, the nearest first, so more cars are not louder.
     */
    sirens(...ears: readonly Ear[]): readonly number[] {
      if (chase.phase !== "chasing") return [];
      const gaps = poses
        .filter(({ dead }) => !dead)
        .map((pose) =>
          Math.min(...ears.map((ear) => Math.hypot(away(ear)(pose), ear.height ?? 0))),
        );
      return gaps.sort((a, b) => a - b).slice(0, 2);
    },
    /**
     * REQ-082: a tank that rolls takes the police cars that it touches out of the chase, but not
     * while the police hold the player.
     */
    rollOver(
      tank: MovingCar & Flying,
      { length, width }: Pick<VehicleSpec, "length" | "width">,
    ): void {
      if (chase.phase === "caught" || Math.abs(tank.speed) < ROLLS) return;
      const hull = { ...tank, halfLength: length / 2, halfWidth: width / 2 };
      everyPlace().forEach((pose, slot) => {
        if (!pose || isOver(tank, bodyOf(pose)) || !boxContact(hull, bodyOf(pose))) return;
        if (!pose.dead) rams(slot, POLICE.wreckSpeed, Infinity);
        finish(slot, pose);
      });
    },
    /** REQ-067: the player's vehicle comes down on the car with this place in `boxes`, so fast. */
    land(id: number, speed: number): void {
      const there = everyPlace().flatMap((pose, slot) => (pose ? [{ pose, slot }] : []));
      const under = there[id];
      if (under) strike(under.slot, under.pose, speed, Infinity);
    },
    /**
     * The player's car moved out of the police cars, or undefined when they do not touch. Nor when the
     * hit makes a wreck of one: the pile-up takes over that crash in the next step.
     */
    stopCar<T extends MovingCar & Flying>(
      car: T,
      { length, width, soft }: Pick<VehicleSpec, "length" | "width" | "soft"> = redHatchback,
    ): T | undefined {
      const solid = everyPlace().flatMap((pose, index) =>
        pose && !isOver(car, bodyOf(pose)) ? [{ ...bodyOf(pose), index, pose }] : [],
      );
      const result = resolveCarAgainstBoxes(car, solid, length / 2, width / 2);
      const { car: freed, hit, impact: speed, normal, point } = result;
      const target = solid[hit];
      if (!target) return undefined;
      // A bicycle that runs into a police car hurts nobody (REQ-093).
      if (soft) return freed;
      const [towardsX, towardsZ] = travelOf(car);
      const own = -Math.abs(car.speed) * (towardsX * normal[0] + towardsZ * normal[1]);
      if (strike(target.index, target.pose, speed, own)) return undefined;
      if (point && speed >= DENTS) {
        const [x, z] = point;
        // The push goes away from the player's car; 0 - n keeps a zero positive.
        const dent = [0 - normal[0], 0, 0 - normal[1]] as const;
        knocks.push({ index: target.index, x, y: target.pose.y + BUMPER_HEIGHT, z, dent, speed });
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
