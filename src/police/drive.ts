// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police car of a chase (REQ-051): it appears on a street out of view, drives to the player
 * over the lanes of the traffic, and straight at the player on the last metres. No three.js
 * scene and no DOM. Every move goes through the collision sweep of the player's car, so the
 * police car stops at houses, walls, fences, trees and posts. When it is stuck it backs off, and
 * then starts again at a new place out of view.
 */
import { collideCar, type CarCollisionGrid, type CrashContact } from "../car/collision";
import type { CarState } from "../car/physics";
import { limitCar } from "../car/session";
import { CAR_LENGTH, CAR_WIDTH } from "../car/spec";
import type { ContainsPoint } from "../game/worldArea";
import { resolveCarAgainstBoxes, type Box, type Velocity } from "../npc/collision";
import { lanePose, nearestOnLane, type Lane, type RoadGraph } from "../npc/graph";
import { idmAcceleration, type IdmParameters } from "../npc/idm";
import type { Slot } from "../npc/spawn";
import { oppositeWidth } from "../npc/traffic";
import type { ChasePhase } from "./chase";
import { createRoads, type LaneSpot, type Leg, type WayField } from "./route";
import { POLICE, steps } from "./rules";
import {
  approach,
  bendSpeed,
  brakeSpeed,
  countTurn,
  mustBackOff,
  pursue,
  roll,
  wrapAngle,
  type Drive,
  type Motion,
} from "./steer";

export interface PoliceWorld {
  readonly graph: RoadGraph;
  /** The collision grid now: a broken post leaves it. */
  readonly grid: () => CarCollisionGrid;
  readonly heightAt: (x: number, z: number) => number;
  /** The playable area. */
  readonly contains: ContainsPoint;
  /** An integer in [0, count), from seeded random numbers. */
  readonly pick: (count: number) => number;
}

export interface PoliceView {
  /** Whom to chase: the player's car while driving, else the walker. Speed in m/s, signed. */
  readonly player: Motion;
  /** Every other car as a solid box: traffic, thrown cars and the player's car. */
  readonly boxes: readonly (Box & Velocity)[];
  /** True where the camera sees a place. */
  readonly canSee: (x: number, z: number) => boolean;
}

export interface PolicePose extends Motion {
  /** Height of the ground under the car. */
  readonly y: number;
  /** A post the car ran into in this step, for the rules of REQ-041. */
  readonly post?: CrashContact;
}

/** The box of the collision sweep; the model (model.ts) fits inside it. */
export const HALF_LENGTH = CAR_LENGTH / 2;
export const HALF_WIDTH = CAR_WIDTH / 2;

/** A quick driver: short gaps, strong brakes. */
const PURSUIT: IdmParameters = {
  maxAcceleration: POLICE.acceleration,
  comfortableBraking: POLICE.braking,
  timeHeadway: POLICE.timeHeadway,
  minimumGap: POLICE.minimumGap,
  exponent: 4,
  hardestBraking: POLICE.hardestBraking,
};

const STOP: Drive = { speed: 0, curve: 0 };

type Place = Pick<Motion, "x" | "z">;
const between = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.z - b.z);
const solid = ({ x, z, heading, speed }: Motion): CarState => ({
  x,
  z,
  heading,
  speed,
  steerAngle: 0,
});

/** A car ahead on the way: the free gap to it and its speed along the way. */
interface Ahead {
  readonly gap: number;
  readonly speed: number;
}

/** The police car while it exists. */
interface Unit {
  car: Motion;
  track: LaneSpot;
  /** Distance to the left of the lane, while it passes other cars. */
  shift: number;
  /** It drives straight at the player. */
  direct: boolean;
  /** The last look for a free line to the player, and the step of the next look. */
  clear: boolean;
  lookAt: number;
  /** Steps in a row in which it stood although it wanted to drive. */
  stalled: number;
  /** Steps left of backing off, and the curve of it. */
  backing: number;
  /** Steps left of driving on after that, before it may back off for its aim again. */
  onward: number;
  backCurve: number;
  /** How far it has turned since the anchor (rad, signed), and the least and most of that. */
  turned: number;
  least: number;
  most: number;
  /** Where it last made progress, when (in steps), and how much turning has counted there. */
  anchor: Place & { at: number; turn: number };
}

export function createPoliceDriver(world: PoliceWorld) {
  const { graph } = world;
  const roads = createRoads(graph);
  const laneAt = (index: number) => graph.lanes[index] as Lane;
  let clock = 0;
  let unit: Unit | undefined;
  let field: WayField = roads.wayTo(new Map());
  let planAt = 0;
  let placeAt = 0;
  /** The step in which it began to drive off. */
  let leftAt: number | undefined;

  const isFree = (at: Motion) => !collideCar(world.grid(), solid(at), solid(at)).contact;

  /** The lanes that lead to the player: the closest one and those about as close. */
  function lanesOf(player: Place, spread: number): Map<number, number> {
    for (const reach of POLICE.playerSearch) {
      const near = roads.near(player.x, player.z, reach);
      const closest = near[0]?.gap ?? 0;
      const goals = near.filter(({ gap }) => gap <= closest + spread);
      if (goals.length > 0) return new Map(goals.map(({ lane, s }) => [lane, s]));
    }
    return new Map();
  }

  /** The start of a chase: a street place in the ring with a short way, out of view if any. */
  function findPlace(view: PoliceView, hiddenOnly: boolean): Slot | undefined {
    const { player, boxes, canSee } = view;
    const places = roads
      .ring(player.x, player.z, POLICE.spawnMin, POLICE.spawnMax)
      .map((slot) => ({ slot, way: roads.distance(field, { lane: slot.ref, s: slot.at }) }))
      .filter(
        ({ slot, way }) =>
          way < Infinity &&
          world.contains(slot.x, slot.z) &&
          boxes.every((box) => between(box, slot) >= POLICE.spawnSpacing) &&
          isFree({ ...lanePose(laneAt(slot.ref), slot.at), speed: 0 }),
      );
    const hidden = places.filter(({ slot }) => !canSee(slot.x, slot.z));
    if (hidden.length === 0) {
      if (hiddenOnly) return undefined;
      // Everything is in view: the farthest place shows it the least.
      return places.sort((a, b) => between(b.slot, player) - between(a.slot, player))[0]?.slot;
    }
    const best = Math.min(...hidden.map(({ way }) => way));
    const good = hidden.filter(({ way }) => way <= best + POLICE.spawnChoice);
    return good[world.pick(good.length)]?.slot;
  }

  /** Puts the car on the road, when there is a place now. */
  function place(view: PoliceView, hiddenOnly: boolean) {
    if (clock < placeAt) return;
    placeAt = clock + steps(POLICE.spawnRetry);
    for (const spread of POLICE.playerLanes) {
      field = roads.wayTo(lanesOf(view.player, spread));
      const slot = findPlace(view, hiddenOnly);
      if (slot) {
        putAt(slot);
        return;
      }
    }
  }

  function putAt(slot: Slot) {
    const lane = laneAt(slot.ref);
    const car = { ...lanePose(lane, slot.at), speed: Math.min(lane.speed, POLICE.maxSpeed) };
    unit = {
      car,
      track: { lane: slot.ref, s: slot.at },
      shift: 0,
      direct: false,
      clear: false,
      lookAt: clock,
      stalled: 0,
      backing: 0,
      onward: 0,
      backCurve: 0,
      turned: 0,
      least: 0,
      most: 0,
      anchor: { x: car.x, z: car.z, at: clock, turn: 0 },
    };
    planAt = clock + steps(POLICE.replanTime);
  }

  const gapTo = (car: Place, spot: LaneSpot) => between(car, lanePose(laneAt(spot.lane), spot.s));

  /** Moves the place on the lane along with the car, and on to the next lanes of the way. */
  function follow({ car, track }: Unit): LaneSpot {
    let spot = { lane: track.lane, s: nearestOnLane(laneAt(track.lane), car.x, car.z).s };
    for (;;) {
      const lane = roads.next(field, spot.lane);
      // The next lane may run back beside this one, so only the end of this lane leads there.
      const left = laneAt(spot.lane).length - spot.s;
      if (lane === undefined || left > POLICE.aimMax) return spot;
      const ahead = { lane, s: nearestOnLane(laneAt(lane), car.x, car.z).s };
      if (gapTo(car, ahead) > gapTo(car, spot)) return spot;
      spot = ahead;
    }
  }

  /**
   * The best lane from here. On its lane the car goes on or turns round; off it, or at a dead
   * end, any lane close by will do.
   */
  function choose({ car, track }: Unit, avoid: PoliceView["boxes"]): LaneSpot {
    /** The way from a lane, longer when it leads past the player's car. */
    const wayFrom = (spot: LaneSpot) => {
      const legs = roads.legs(field, spot, POLICE.trafficRange);
      const blocked = boxAhead(legs, avoid, 0, 0, POLICE.trafficRange);
      return roads.distance(field, spot) + (blocked ? POLICE.blockedCost : 0);
    };
    const off = gapTo(car, track) > POLICE.offLane || roads.distance(field, track) === Infinity;
    let best = track;
    let cost = off ? Infinity : wayFrom(track);
    const heading = lanePose(laneAt(track.lane), track.s).heading;
    for (const near of roads.near(car.x, car.z, off ? POLICE.laneSearch : POLICE.offLane)) {
      const against = Math.cos(near.heading - (off ? car.heading : heading)) < -0.5;
      if (!off && !against) continue;
      const way = wayFrom(near) + near.gap + (against ? POLICE.turnCost : 0);
      if (way >= cost) continue;
      best = { lane: near.lane, s: near.s };
      cost = way;
    }
    return best;
  }

  /** The lanes where the car can start: its own one and those beside it. */
  const lanesFrom = ({ car, track }: Unit): readonly LaneSpot[] => [
    track,
    ...roads.near(car.x, car.z, POLICE.offLane),
  ];

  /** The way to the player, over lanes that the car can get to if there are any. */
  function wayToPlayer(state: Unit, player: Place): WayField {
    const from = lanesFrom(state);
    let way = field;
    for (const spread of POLICE.playerLanes) {
      way = roads.wayTo(lanesOf(player, spread));
      if (from.some((spot) => roads.distance(way, spot) < Infinity)) return way;
    }
    return way;
  }

  /**
   * A place to drive off to that the car can get to: far from the player and closer to the
   * police car. On streets that lead nowhere else, the farthest one.
   */
  function wayOut(state: Unit, player: Place): Map<number, number> {
    const open = roads.after(lanesFrom(state).map(({ lane }) => lane));
    const places = (min: number, max: number) =>
      roads.ring(player.x, player.z, min, max).filter(({ ref }) => open.has(ref));
    const far = places(POLICE.leaveMin, POLICE.leaveMax);
    const onItsSide = far.filter((slot) => between(slot, state.car) < between(slot, player));
    const choice = onItsSide.length > 0 ? onItsSide : far;
    const slot =
      choice[world.pick(choice.length)] ??
      places(0, POLICE.leaveMin).sort((a, b) => between(b, player) - between(a, player))[0];
    return new Map(slot && [[slot.ref, slot.at]]);
  }

  /**
   * The nearest box within `from`..`to` metres along the way that stands or drives where the
   * car would, `shift` metres to the left of the lane.
   */
  function boxAhead(
    legs: readonly Leg[],
    boxes: PoliceView["boxes"],
    shift: number,
    from: number,
    to: number,
  ): Ahead | undefined {
    let found: Ahead | undefined;
    for (const box of boxes) {
      for (const { lane, start } of legs) {
        const hit = nearestOnLane(laneAt(lane), box.x, box.z);
        const at = start + hit.s;
        const pose = lanePose(laneAt(lane), hit.s);
        const turn = box.heading - pose.heading;
        const sin = Math.abs(Math.sin(turn));
        const cos = Math.abs(Math.cos(turn));
        const long = box.halfLength * cos + box.halfWidth * sin;
        const wide = box.halfLength * sin + box.halfWidth * cos;
        // A box beyond the end of the lane is not on it.
        if (between(box, pose) > Math.abs(hit.offset) + long) continue;
        if (Math.abs(-hit.offset - shift) >= wide + HALF_WIDTH + POLICE.sideGap) continue;
        if (at < from || at > to) continue;
        const gap = at - long - HALF_LENGTH;
        if (!found || gap < found.gap) found = { gap, speed: box.speed * Math.cos(turn) };
      }
    }
    return found;
  }

  /** Moves aside to pass a car when the lane beside is free, else keeps its distance to it. */
  function passTraffic(state: Unit, legs: readonly Leg[], boxes: PoliceView["boxes"]) {
    const { trafficRange, passRange, passShift, stepsPerSecond } = POLICE;
    const beside = -2 * HALF_LENGTH;
    let target = 0;
    if (boxAhead(legs, boxes, 0, beside, trafficRange)) {
      // On a narrow street the opposite lane is closer than the width that two cars need.
      const opposite = oppositeWidth(graph, state.track.lane, state.track.s) ?? 0;
      const width = Math.max(opposite, POLICE.passLeast);
      if (!boxAhead(legs, boxes, width, beside, passRange)) target = width;
    }
    state.shift = approach(state.shift, target, passShift / stepsPerSecond);
    const ahead = boxAhead(legs, boxes, state.shift, 0, trafficRange);
    if (!ahead) return undefined;
    const { speed } = state.car;
    return {
      gap: ahead.gap,
      limit: idmAcceleration(speed, POLICE.maxSpeed, ahead.gap, speed - ahead.speed, PURSUIT),
    };
  }

  /**
   * True when the car fits all along the straight line to its stop before the player. The boxes
   * tested touch each other, so together they cover the whole strip. This costs far less than a
   * collision sweep over the same line.
   */
  function lineIsFree(car: Motion, player: Place): boolean {
    const length = between(car, player) - POLICE.stopRange;
    const heading = Math.atan2(player.x - car.x, player.z - car.z);
    const pieces = Math.ceil(length / CAR_LENGTH);
    for (let i = 0; i <= pieces; i++) {
      const along = (length * i) / pieces;
      const x = car.x + Math.sin(heading) * along;
      const z = car.z + Math.cos(heading) * along;
      if (!isFree({ x, z, heading, speed: 0 })) return false;
    }
    return true;
  }

  /** Straight at the player: close, and nothing solid in between at the last look. */
  function seesPlayer(state: Unit, player: Motion): boolean {
    const distance = between(state.car, player);
    if (distance > (state.direct ? POLICE.directKeep : POLICE.directRange)) return false;
    if (distance <= POLICE.stopRange) return true;
    if (clock >= state.lookAt) {
      state.clear = lineIsFree(state.car, player);
      state.lookAt = clock + steps(POLICE.lookTime);
    }
    return state.clear;
  }

  interface Plan {
    readonly drive: Drive;
    /** The most acceleration that the car ahead leaves, in m/s². */
    readonly limit?: number;
    /** It waits behind a car, so it may stand for longer before it backs off. */
    readonly waits?: boolean;
    /** Where it steers to. */
    readonly aim?: Place;
    /** No way leads on from here, so it stands although it has not arrived. */
    readonly noWay?: boolean;
  }

  function planDirect({ car }: Unit, player: Motion): Plan {
    const distance = between(car, player);
    const heading = Math.atan2(player.x - car.x, player.z - car.z);
    const away = Math.max(0, player.speed * Math.cos(player.heading - heading));
    const speed = Math.min(POLICE.maxSpeed, away + brakeSpeed(distance - POLICE.stopRange));
    return { drive: pursue(car, player, speed), aim: player };
  }

  function planLanes(state: Unit, view: PoliceView, leaving: boolean): Plan {
    const { car, track } = state;
    const way = roads.distance(field, track);
    // Without a way it waits here until it can start again at a new place.
    if (way === Infinity) return { drive: STOP, noWay: true };
    const legs = roads.legs(field, track, POLICE.wayAhead);
    const others = leaving
      ? view.boxes
      : view.boxes.filter((box) => between(box, view.player) > POLICE.ownCar);
    // On its way back to a lane it meets no traffic of that lane yet.
    const onLane = gapTo(car, track) <= POLICE.offLane;
    const ahead = passTraffic(state, legs, onLane ? others : []);
    const reach = Math.min(POLICE.aimMax, POLICE.aimBase + POLICE.aimTime * Math.abs(car.speed));
    const pose = roads.poseAt(legs, reach);
    const aim = {
      x: pose.x + Math.cos(pose.heading) * state.shift,
      z: pose.z - Math.sin(pose.heading) * state.shift,
    };
    const speed = Math.min(
      leaving ? POLICE.leaveSpeed : POLICE.maxSpeed,
      bendSpeed((distance) => roads.poseAt(legs, distance).heading, car.speed),
      brakeSpeed(way),
    );
    const drive = pursue(car, aim, speed);
    if (!ahead) return { drive, aim };
    return { drive, aim, limit: ahead.limit, waits: ahead.gap < POLICE.stopRange };
  }

  /** Backs off when the car stands although it wants to drive, or cannot turn to its aim. */
  function backOff(state: Unit, plan: Plan): Plan {
    const { car } = state;
    const { drive, aim } = plan;
    if (!aim || drive.speed < POLICE.standing) {
      state.stalled = 0;
      state.backing = 0;
      return plan;
    }
    state.stalled = Math.abs(car.speed) < POLICE.standing ? state.stalled + 1 : 0;
    const stalled = state.stalled >= steps(plan.waits ? POLICE.waitTime : POLICE.stallTime);
    if (stalled) state.stalled = 0;
    state.onward = Math.max(0, state.onward - 1);
    if (state.backing > 0) {
      // Something behind stops it: forward again.
      state.backing = stalled ? 0 : state.backing - 1;
      if (state.backing === 0) state.onward = steps(POLICE.backTime);
    } else if (stalled || (state.onward === 0 && mustBackOff(car, aim))) {
      const aside = wrapAngle(Math.atan2(aim.x - car.x, aim.z - car.z) - car.heading);
      state.backing = steps(POLICE.backTime);
      state.backCurve = -Math.sign(aside) / POLICE.turnRadius;
    }
    if (state.backing === 0) return plan;
    return { drive: { speed: -POLICE.crawlSpeed, curve: state.backCurve }, aim };
  }

  /** Moves the car: first the walls, then the other cars, and the walls again. */
  function move(state: Unit, plan: Plan, view: PoliceView): CrashContact | undefined {
    const before = solid(state.car);
    const next = roll(state.car, plan.drive, plan.limit);
    // Across due north the heading jumps by a full circle. The sweep must see the small turn.
    const turn = wrapAngle(next.heading - before.heading);
    const wanted = solid({ ...next, heading: before.heading + turn });
    const free = collideCar(world.grid(), before, wanted);
    let { car } = free;
    const touched = resolveCarAgainstBoxes(car, view.boxes, HALF_LENGTH, HALF_WIDTH);
    if (touched.hit >= 0) car = collideCar(world.grid(), before, touched.car).car;
    const { x, z, heading, speed } = limitCar(before, car, world.contains);
    state.turned += wrapAngle(heading - before.heading);
    state.car = { x, z, heading: wrapAngle(heading), speed };
    return free.contact?.kind === "post" ? free.contact : undefined;
  }

  const standsFor = ({ anchor }: Unit, seconds: number) => clock - anchor.at >= steps(seconds);

  /**
   * True when the car has made no progress for a while although it has somewhere to go. Progress
   * is a new place or, on the spot, up to half a turn: a car that only rocks to and fro is stuck.
   */
  function isStuck(state: Unit, plan: Plan, phase: ChasePhase): boolean {
    const { car, anchor, turned } = state;
    const arrived = !plan.noWay && Math.abs(plan.drive.speed) < POLICE.standing;
    // A car that drives off has not arrived anywhere until it is gone.
    if ((arrived && phase !== "leaving") || between(car, anchor) > POLICE.stuckRange) {
      state.anchor = { x: car.x, z: car.z, at: clock, turn: 0 };
      state.turned = state.least = state.most = 0;
      return false;
    }
    state.least = Math.min(state.least, turned);
    state.most = Math.max(state.most, turned);
    const turn = countTurn(state.most - state.least, anchor.turn);
    // While it drives off the limit is longer than a turn takes, so there only a new place counts.
    if (phase === "chasing" && turn > anchor.turn) state.anchor = { ...anchor, at: clock, turn };
    return standsFor(state, POLICE.stuckTime);
  }

  /** Looks where the player (or the way out) is now, and takes the best lane there. */
  function replan(state: Unit, phase: ChasePhase, view: PoliceView) {
    const chasing = phase === "chasing";
    const way = roads.distance(field, state.track);
    const again = way < POLICE.stopRange || way === Infinity || standsFor(state, POLICE.stuckTime);
    if (chasing) field = wayToPlayer(state, view.player);
    else if (clock === leftAt || again) field = roads.wayTo(wayOut(state, view.player));
    state.track = choose(state, chasing ? [] : view.boxes);
    planAt = clock + steps(POLICE.replanTime);
  }

  function gone(state: Unit, view: PoliceView, since: number): boolean {
    const { car } = state;
    const away = between(car, view.player);
    if (away >= POLICE.goneFar || clock - since >= steps(POLICE.leaveTime)) return true;
    return (
      (away >= POLICE.goneRange || standsFor(state, POLICE.goneStuck)) && !view.canSee(car.x, car.z)
    );
  }

  /**
   * One fixed step in a phase of the chase. Returns the police car, or undefined while there is
   * none: before a place is found, after it has gone, and without a chase.
   */
  function step(phase: ChasePhase, view: PoliceView): PolicePose | undefined {
    clock += 1;
    if (phase !== "leaving") leftAt = undefined;
    else leftAt ??= clock;
    if (phase === "idle") unit = undefined;
    if (phase === "chasing" && !unit) place(view, false);
    if (unit && leftAt !== undefined && gone(unit, view, leftAt)) unit = undefined;
    if (!unit) return undefined;
    if (clock >= planAt || clock === leftAt) replan(unit, phase, view);
    unit.track = follow(unit);
    unit.direct = phase === "chasing" && seesPlayer(unit, view.player);
    let plan: Plan = { drive: STOP };
    if (unit.direct) plan = planDirect(unit, view.player);
    else if (phase !== "caught") plan = planLanes(unit, view, phase === "leaving");
    const post = move(unit, backOff(unit, plan), view);
    const stuck = isStuck(unit, plan, phase) && phase === "chasing";
    if (stuck && !view.canSee(unit.car.x, unit.car.z)) place(view, true);
    const { car } = unit;
    return { ...car, y: world.heightAt(car.x, car.z), ...(post && { post }) };
  }

  /**
   * A short trial chase near a street, with a driver of its own. The first steps of the first
   * chase take several times as long as later ones, so call this once while the game loads. It
   * changes nothing in this driver and takes none of its random numbers.
   */
  function warmUp(player: Place): void {
    const trial = createPoliceDriver({ ...world, pick: () => 0 });
    const view = { player: { ...player, heading: 0, speed: 0 }, boxes: [], canSee: () => false };
    for (const phase of ["chasing", "leaving"] as const) {
      for (let i = 0; i < steps(POLICE.warmUpTime); i++) trial.step(phase, view);
    }
  }

  return { step, warmUp };
}

export type PoliceDriver = ReturnType<typeof createPoliceDriver>;
