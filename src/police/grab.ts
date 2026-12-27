// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * How an officer gets to a tank that stands (REQ-095): one gets out of a police car, runs to the hull
 * and grabs the player; when the tank drives on, they go back. It moves one officer at most. Pure.
 * The game does not use this file yet: that comes when officers pull the player out of a tank (REQ-095).
 *
 * watch -> door: the tank has stood for 2 s, and a police car that stands has a way of at most 13 m.
 * door -> run: after 0.5 s.
 * run -> pull: at the hull while the tank stands. This is the catch.
 * door, run -> back: the tank moved, or no way leads to the hull any more.
 * back -> run: the tank has stood for 2 s again, and there is a way.
 * back -> watch: in the car again, or taken away unseen because the car has gone.
 */
import type { CarPose } from "../car/session";
import { tank as TANK } from "../car/spec";
import { createFigurePose } from "../character/pose";
import { OFFICER_RADIUS, SCENE, type Player3D } from "./arrest";
import { doorPose, smooth } from "./arrestPoses";
import type { PolicePose, PoliceView } from "./drive";
import { apart, findFootpath, lineIsOpen, LONGEST_WAY, type Spot, type Squares } from "./footpath";
import { createOnFoot, ON_FOOT, type OnFoot, type OnFootWorld } from "./onFoot";
import { POLICE, steps } from "./rules";
import { HALF_WIDTH, longerBy, type Solid } from "./space";
import { bodyOf } from "./squad";
import { wrapAngle } from "./steer";

/** Times in seconds, lengths in metres, speeds in m/s; first guesses for the owner to judge. */
export const GRAB = {
  /** The tank must stand this long. */
  still: 2,
  run: 3,
  back: 5,
  /** The officer stands this far from the hull, at one of these places along it. */
  beside: 0.45,
  places: [0.6, -0.6, 1.8, -1.8],
  /** A tank that turns faster than this (rad/s) is not safe: they wait this far from its middle. */
  turning: 0.3,
  clear: 4.8,
  /** Their car waits this long for them on the way back. */
  hold: 5,
  /** Without a car they go when nobody has seen them for this long, or this far from the tank. */
  unseen: 1,
  farOff: 60,
  /** With a police car close and nobody at the hull, the plain rule of the chase catches by then. */
  plain: 10,
  /** Seconds until the next search after one that found no way. */
  retry: 0.5,
} as const;

/** The doors of a police car: to its left (1) or right (-1), and how far ahead, as in arrest.ts. */
const DOORS = [
  [1, 0.35],
  [-1, 0.35],
  [1, -0.6],
  [-1, -0.6],
] as const;
const SEAT = 0.45;
/** A way is planned with this much more room (m), as in arrest.ts. */
const WAY_MARGIN = 0.1;
const DOOR_GAP = OFFICER_RADIUS + WAY_MARGIN + 0.03;
const HULL = { halfLength: TANK.length / 2, halfWidth: TANK.width / 2 };
/** So near (m) the plain rule of the chase counts a police car. */
const CLOSE = POLICE.catchRange + longerBy(TANK);
/** So far (m) a tank gets in one step at the speed from which on the plain rule lets it go. */
const SLOW_STEP = POLICE.catchSpeed / POLICE.stepsPerSecond;
/** The hull moved or turned so far (m, rad) that the officer needs a new place beside it. */
const SHIFTED = 0.1;
const TURNED = 0.05;
/** A police car that moved so far (m) has left its officer behind. */
const CAR_LEFT = 0.5;
/** Within this distance (m) of where they stand, officers have room. */
const NEAR = 0.2;
const DOOR_STEPS = steps(SCENE.doorTime);

export type GrabState = "watch" | "door" | "run" | "back" | "pull";

export interface GrabView {
  readonly tank: CarPose & { readonly speed: number };
  /** Seconds that the tank has been standing (standstill.ts). */
  readonly still: number;
  /** How fast it turns (rad/s). */
  readonly yawRate: number;
  /** Every vehicle but this tank and the police cars, with its speed. */
  readonly vehicles: readonly Solid[];
  /** The police cars; each keeps its place in the list. */
  readonly cars: readonly (PolicePose | undefined)[];
  readonly canSee: PoliceView["canSee"];
}

/** A door of a police car with room before it, and the seat behind it. */
interface Door {
  readonly slot: number;
  readonly spot: Spot;
  readonly seat: Spot;
}

/** The officer who is out, and the car that they came from. */
interface Sent {
  readonly officer: OnFoot;
  readonly slot: number;
  readonly parked: Spot;
  readonly door: Spot;
  readonly seat: Spot;
  /** Steps out of the door so far, up to DOOR_STEPS. */
  out: number;
  /** Their car has gone. */
  left: boolean;
  /** The tank for which their way was planned, or undefined when it leads elsewhere. */
  planned: CarPose | undefined;
}

/** A place `side` metres to the left and `ahead` metres before the middle of a vehicle. */
function beside({ x, z, heading }: CarPose, side: number, ahead: number): Spot {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return { x: x + side * cos + ahead * sin, z: z - side * sin + ahead * cos };
}

/** The places beside the hull, and those at its ends, which count only when no side can be reached. */
function placesAt(tank: CarPose): readonly [sides: Spot[], ends: Spot[]] {
  const [side, end] = [HULL.halfWidth + GRAB.beside, HULL.halfLength + GRAB.beside];
  return [
    GRAB.places.flatMap((ahead) => [beside(tank, side, ahead), beside(tank, -side, ahead)]),
    [beside(tank, 0, end), beside(tank, 0, -end)],
  ];
}

const between = (a: number, b: number, t: number) => a + (b - a) * t;

export function createGrab({ free, heightAt }: OnFootWorld) {
  let state: GrabState = "watch";
  let sent: Sent | undefined;
  /** The next pair of start and goal to look at, and the steps until the next round. */
  let turn = 0;
  let pause = 0;
  /** Which places are free, kept for one round: a tank that nobody can reach costs less so. */
  let squares: Squares = new Map();
  /** Steps in a row in which the plain rule could catch: the tank slow, a police car close to it. */
  let close = 0;
  /** Where the tank was one step before. Its speed over the ground counts, not that of the tracks. */
  let before: Spot | undefined;
  /** Steps on the way back, and those in a row in which nobody saw the officer without a car. */
  let returning = 0;
  let unseen = 0;
  const pose = createFigurePose();
  const clear = (x: number, z: number) => free(x, z, WAY_MARGIN);

  /** The free doors of each police car that stands, the nearest car first. */
  const doorsOf = ({ cars, tank }: GrabView): Door[][] =>
    cars
      .flatMap((car, slot) =>
        car && Math.abs(car.speed) < POLICE.standing ? [{ car, slot, away: apart(car, tank) }] : [],
      )
      .sort((a, b) => a.away - b.away)
      .map(({ car, slot }) =>
        DOORS.map(([side, ahead]) => ({
          slot,
          spot: beside(car, side * (HALF_WIDTH + DOOR_GAP), ahead),
          seat: beside(car, side * SEAT, ahead),
        })).filter(({ spot }) => clear(spot.x, spot.z)),
      );

  /**
   * Looks for a way to the hull from a place of the first group, then of the next one. It tries one
   * pair per step, the shortest first, so a tank that nobody can reach costs little. "none" when the
   * last pair has no way either.
   */
  function search<T extends { readonly spot: Spot }>(
    starts: () => readonly (readonly T[])[],
    tank: CarPose,
  ) {
    if (pause > 0) {
      pause -= 1;
      return undefined;
    }
    const groups = starts();
    const pairs = placesAt(tank).flatMap((places) => {
      const goals = places.filter(({ x, z }) => clear(x, z));
      return groups.flatMap((group) =>
        group
          .flatMap((start) => goals.map((goal) => ({ start, goal, away: apart(start.spot, goal) })))
          .filter(({ away }) => away <= LONGEST_WAY)
          .sort((a, b) => a.away - b.away)
          // The nearest door is enough for each goal: from the next one it is no better.
          .filter(({ goal }, i, all) => all.findIndex((pair) => pair.goal === goal) === i),
      );
    });
    if (turn === 0) squares = new Map();
    const pair = pairs[turn];
    turn += 1;
    if (!pair) {
      turn = 0;
      pause = steps(GRAB.retry);
      return "none";
    }
    const { start, goal } = pair;
    // From the hull, as the room round a tank that nobody can reach is small. Where an officer
    // stands, they have room, also when a vehicle is so near that the margin is not free.
    const isFree = (x: number, z: number) => apart({ x, z }, start.spot) < NEAR || clear(x, z);
    const way = findFootpath(goal, start.spot, isFree, squares);
    if (!way) return undefined;
    turn = 0;
    return { way: way.reverse(), start };
  }

  /** Sends an officer, if a police car stands near enough. */
  function callOut(view: GrabView) {
    const found = search(() => doorsOf(view), view.tank);
    if (found === undefined || found === "none") return;
    const { slot, spot, seat } = found.start;
    const car = view.cars[slot] as PolicePose;
    const heading = Math.atan2(spot.x - car.x, spot.z - car.z);
    const officer = createOnFoot({ free, heightAt }, { ...spot, heading });
    officer.lead(found.way);
    const parked = { x: car.x, z: car.z };
    sent = { officer, slot, parked, door: spot, seat, out: 0, left: false, planned: view.tank };
    state = "door";
  }

  function turnBack({ officer }: Sent) {
    state = "back";
    officer.lead(undefined);
    returning = unseen = 0;
  }

  /** A new way to the hull from where the officer is. */
  function plan(now: Sent, { tank }: GrabView): "found" | "none" | undefined {
    const found = search(() => [[now.officer]], tank);
    if (found === undefined || found === "none") return found;
    now.officer.lead(found.way);
    now.planned = tank;
    return "found";
  }

  /** All the vehicles that the officer minds. A tank that stands is no danger, whatever it pushes. */
  const around = ({ vehicles, cars, tank, still }: GrabView): Solid[] => [
    ...vehicles,
    ...cars.flatMap((car) => (car ? [bodyOf(car)] : [])),
    { ...tank, ...HULL, speed: still >= GRAB.still ? 0 : tank.speed },
  ];

  /** One step towards the hull. True when the officer has the player. */
  function run(now: Sent, view: GrabView): boolean {
    const { officer } = now;
    const { tank } = view;
    const vehicles = around(view);
    if (Math.abs(view.yawRate) > GRAB.turning) {
      const away = apart(officer.spot, tank);
      const retreats = away < GRAB.clear;
      if (retreats) {
        const [from, share] = [officer.spot, GRAB.clear / away];
        const goal = {
          x: between(tank.x, from.x, share),
          z: between(tank.z, from.z, share),
        };
        officer.lead(lineIsOpen(from, goal, (x, z) => free(x, z, 0)) ? [from, goal] : undefined);
        now.planned = undefined;
      }
      const keepOut = retreats ? undefined : { x: tank.x, z: tank.z, radius: GRAB.clear };
      officer.step({ speed: retreats ? GRAB.back : GRAB.run, face: tank, vehicles, keepOut });
      return false;
    }
    const { planned } = now;
    const shifted =
      !planned ||
      apart(planned, tank) > SHIFTED ||
      Math.abs(wrapAngle(planned.heading - tank.heading)) > TURNED;
    // A way to where the hull was does not count, nor does the one away from a turning tank.
    if (shifted) officer.lead(undefined);
    if (!officer.leads && plan(now, view) === "none") {
      turnBack(now);
      return false;
    }
    officer.step({ speed: GRAB.run, face: tank, vehicles });
    return officer.there;
  }

  /** One step back to the car and into it, or away when the car has gone. */
  function goBack(now: Sent, view: GrabView) {
    const { officer, door, left } = now;
    returning += 1;
    if (!left && apart(officer.spot, door) <= ON_FOOT.there) {
      now.out -= 1;
      if (now.out <= 0) leave();
      return;
    }
    now.out = Math.min(DOOR_STEPS, now.out + 1);
    const { x, z } = officer.spot;
    unseen = left && !view.canSee(x, z) ? unseen + 1 : 0;
    if (unseen >= steps(GRAB.unseen) || (left && apart(officer.spot, view.tank) > GRAB.farOff)) {
      leave();
      return;
    }
    if (left) officer.lead(undefined);
    else if (!officer.leads && returning % steps(GRAB.retry) === 1) {
      officer.lead(findFootpath(officer.spot, door, clear));
    }
    officer.step({ speed: GRAB.back, face: left ? view.tank : door, vehicles: around(view) });
  }

  /** Nobody is out any more. */
  function leave() {
    state = "watch";
    sent = undefined;
  }

  function reset() {
    leave();
    turn = pause = close = 0;
    before = undefined;
  }

  function draw(t: number): Player3D | undefined {
    if (!sent) return undefined;
    const { officer, seat, out } = sent;
    const frame = officer.draw(t);
    const share = out / DOOR_STEPS;
    const outward = smooth(share);
    return {
      x: between(seat.x, frame.x, outward),
      y: frame.figureY,
      z: between(seat.z, frame.z, outward),
      heading: frame.heading,
      pose: doorPose(frame.pose, share, pose),
      shown: out > 0,
      dizzy: false,
      line: undefined,
    };
  }

  return {
    get state(): GrabState {
      return state;
    },
    /** The officer as drawn after the last step. After the grab they stay until the reset. */
    get officer(): Player3D | undefined {
      return draw(1);
    },
    /** The same, `t` of a step after the one before the last. */
    drawOfficer: draw,
    /** The place in the list of the car that the officer came from, unless that car has gone. */
    get from(): number | undefined {
      return sent && !sent.left ? sent.slot : undefined;
    },
    /** The place in the list of the car that must wait for its officer now. */
    get holds(): number | undefined {
      if (!sent || sent.left) return undefined;
      const late = state === "back" && returning > steps(GRAB.hold) && sent.out === DOOR_STEPS;
      return late ? undefined : sent.slot;
    },
    /**
     * One fixed step of 1/60 s, only while the police chase a tank. "on": the plain rule of the chase
     * (a slow vehicle near a police car) must not catch. "done", in one step only: the officer has
     * the player, who is caught now. Undefined: the plain rule counts. After "done" it stays so until
     * the reset.
     */
    step(view: GrabView): "on" | "done" | undefined {
      if (state === "pull") return undefined;
      const { cars, still, tank } = view;
      const stands = still >= GRAB.still;
      if (!stands) turn = pause = 0;
      // Not `still`: a tank that creeps or rocks never stands, and nobody could catch it.
      const slow = before !== undefined && apart(before, tank) < SLOW_STEP;
      close = slow && cars.some((car) => car && apart(car, tank) <= CLOSE) ? close + 1 : 0;
      before = { x: tank.x, z: tank.z };
      if (sent) {
        const car = cars[sent.slot];
        sent.left ||= !car || apart(car, sent.parked) > CAR_LEFT;
      }
      if (!sent) {
        if (stands) callOut(view);
      } else if (!stands) {
        if (state !== "back") turnBack(sent);
        goBack(sent, view);
      } else {
        if (state === "back" && plan(sent, view) === "found") {
          state = sent.out < DOOR_STEPS ? "door" : "run";
        }
        if (state === "back") goBack(sent, view);
        else if (sent.out < DOOR_STEPS) {
          sent.out += 1;
          if (sent.out === DOOR_STEPS) state = "run";
        } else if (run(sent, view)) {
          state = "pull";
          return "done";
        }
      }
      // The plain rule needs its own time to catch.
      return close >= steps(GRAB.plain - POLICE.catchTime) ? undefined : "on";
    },
    /** The chase or the arrest scene is over, or the player has another vehicle: nobody is out. */
    reset,
  };
}

export type Grab = ReturnType<typeof createGrab>;
