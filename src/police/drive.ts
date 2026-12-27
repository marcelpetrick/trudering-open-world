// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police car of a chase (REQ-051): it appears on a street out of view and drives to the player
 * over the lanes of the traffic. It gets round a queue and into a yard on a way of its own
 * (detour.ts), and drives straight at a player whom it sees close by. No three.js scene and no
 * DOM. Every move goes through the collision sweep of the player's car, so the police car stops
 * at houses, walls, fences, trees and posts. When it is stuck it backs off, and then starts again
 * at a new place out of view.
 */
import { collideCar, type CarCollisionGrid, type CrashContact } from "../car/collision";
import type { CarState } from "../car/physics";
import { limitCar } from "../car/session";
import { CAR_LENGTH } from "../car/spec";
import type { ContainsPoint } from "../game/worldArea";
import { boxContact, resolveCarAgainstBoxes, type Box, type Velocity } from "../cars/collision";
import { lanePose, nearestOnLane, type Lane, type Pose, type RoadGraph } from "../npc/graph";
import { idmAcceleration, type IdmParameters } from "../npc/idm";
import type { Slot } from "../npc/spawn";
import { oppositeWidth } from "../npc/traffic";
import type { ChasePhase } from "./chase";
import { createDetour, followTrail, type Detour, type Trail } from "./detour";
import { createRoads, LANE_SPACING, type LaneSpot, type Leg, type WayField } from "./route";
import { POLICE, steps } from "./rules";
import {
  clearOfBoxes,
  clearOfWalls,
  gapToBody,
  HALF_LENGTH,
  HALF_WIDTH,
  HEIGHT,
  swept,
  type Solid,
} from "./space";
import {
  approach,
  asideOf,
  bendSpeed,
  brakeSpeed,
  countTurn,
  mustBackOff,
  pursue,
  roll,
  turnSide,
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
  /** How much farther out the front of the player's vehicle is than that of the red car (longerBy). */
  readonly longer?: number | undefined;
  /** Every other car as a solid box: traffic, thrown cars and the player's car. */
  readonly boxes: readonly (Box & Velocity)[];
  /** The other police cars of the chase (REQ-061), solid too, also right beside the player. */
  readonly partners?: readonly (Box & Velocity)[] | undefined;
  /** The people, and what they sit on: the police car stops before them and never pushes. */
  readonly people: readonly Solid[];
  /** True where the camera sees a place. */
  readonly canSee: (x: number, z: number) => boolean;
}

export interface PolicePose extends Motion {
  /** Height of the ground under the car. */
  readonly y: number;
  /** A post the car ran into in this step, for the rules of REQ-041. */
  readonly post?: CrashContact;
  /** The player has rammed it too hard: it stands, chases nobody and has no light (REQ-061). */
  readonly dead?: true;
}

/** The patrol car of a speed check (REQ-094), for the driver that takes it over. */
export interface ParkedCar {
  readonly pose: PolicePose;
  /** The place on its lane, and how far to the left of it the car stands (m). */
  readonly at: Slot;
  readonly shift: number;
}

/** The box of the collision sweep; the model (model.ts) fits inside it. */
export { HALF_LENGTH, HALF_WIDTH, HEIGHT };

/** A quick driver: short gaps, strong brakes. */
const PURSUIT: IdmParameters = {
  maxAcceleration: POLICE.acceleration,
  comfortableBraking: POLICE.braking,
  timeHeadway: POLICE.timeHeadway,
  minimumGap: POLICE.minimumGap,
  exponent: 4,
  hardestBraking: POLICE.hardestBraking,
};

/**
 * The most acceleration behind another police car, in m/s². All brake equally hard, so among many a
 * car needs no time gap: it only must be able to stop behind the place where the one ahead stops.
 */
const closeUp = (speed: number, { gap, speed: theirs }: Pick<Ahead, "gap" | "speed">) =>
  Math.max(
    -POLICE.hardestBraking,
    (brakeSpeed(gap - POLICE.crowdGap, Math.max(0, theirs)) - speed) * POLICE.stepsPerSecond,
  );

const STOP: Drive = { speed: 0, curve: 0 };
/** So far apart (m) they are after a touch. */
const APART = 0.01;
const CAR_BOX = { halfLength: HALF_LENGTH, halfWidth: HALF_WIDTH };

interface Place {
  readonly x: number;
  readonly z: number;
}
/** The end of a lane and the start of the next one are at most this far (m) apart. */
const LANE_GAP = 2;
const between = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.z - b.z);
const solid = ({ x, z, heading, speed }: Motion): CarState => ({
  x,
  z,
  heading,
  speed,
  steerAngle: 0,
});

/** A thin body from the middle of one square of the flood to the next: half its sizes. */
const NARROW = { long: 0.75, wide: 0.25 };

/** Where someone will be in some seconds, straight on. */
const later = ({ x, z, heading, speed }: Motion, seconds: number): Place => ({
  x: x + Math.sin(heading) * speed * seconds,
  z: z + Math.cos(heading) * speed * seconds,
});

/** The pose `shift` metres to the left of another one. */
const beside = ({ x, z, heading }: Pose, shift: number): Pose => ({
  x: x + Math.cos(heading) * shift,
  z: z - Math.sin(heading) * shift,
  heading,
});

/** A car ahead on the way: the free gap to it and its speed along the way. */
interface Ahead {
  readonly box: Solid;
  readonly gap: number;
  readonly speed: number;
}

/** Where a way off the lane leads to. */
interface Goal extends Place {
  /** The player, not a place on the lane. */
  readonly player: boolean;
  /** Speed at its end. */
  readonly endSpeed: number;
}

/** The police car while it exists. */
interface Unit {
  car: Motion;
  track: LaneSpot;
  /** Distance to the left of the lane, while it passes other cars. */
  shift: number;
  /** It drives straight at the player, and aims this many seconds ahead of them. */
  direct: boolean;
  lead: number;
  /** A slow car ahead holds it up, and there is no room beside it. */
  held: boolean;
  /** The player is off the street, or much closer than by road. */
  apart: boolean;
  /** The player is in front of it or beside it. */
  facing: boolean;
  /** The search for a way off its lane, and the step of the next one. */
  detour: { readonly search: Detour; readonly goal: Goal } | undefined;
  detourAt: number;
  /** The last search found no way to the player, so the next one waits until this step. */
  missedUntil: number;
  /** The found way that it follows, and the steps in a row in which it stood on it. */
  trail: (Trail & { readonly goal: Goal }) | undefined;
  waited: number;
  /** It wants to stand where it is. */
  arrived: boolean;
  /** The last look for a free line to the player, and the step of the next look. */
  clear: boolean;
  lookAt: number;
  /** Steps in a row in which it stood although it wanted to drive. */
  stalled: number;
  /** Steps in a row in which it crept or stood behind a player who drives, with nobody ahead. */
  holdsUp: number;
  /** Until this step it counts as pressed against another car, which may creep on. */
  pressedUntil: number;
  /** Steps left of backing off, and the curve of it. */
  backing: number;
  /** Something stopped it, so it backs off. Else it backs off to turn. */
  blocked: boolean;
  /** Steps left of driving on after that, before it may back off for its aim again. */
  onward: number;
  backCurve: number;
  /** The way round to a place behind it, see turnSide. */
  side: number;
  /** How far it has turned since the anchor (rad, signed), and the least and most of that. */
  turned: number;
  least: number;
  most: number;
  /** Where it last made progress, when (in steps), and how much turning has counted there. */
  anchor: Place & { at: number; turn: number };
}

/** What the cars of one chase share (REQ-061), so that more cars cost little more. */
export function createPoliceOffice(graph: RoadGraph) {
  const roads = createRoads(graph);
  /** The way to the player's lanes, found anew only when the player has moved. */
  const known = new Map<
    number,
    { readonly place: Place; readonly way: WayField; readonly found: number }
  >();
  /** More cars chase than come by time alone. */
  let crowded = false;
  /** Steps so far. */
  let clock = 0;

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

  /** Each car says here whether it searches a way of its own: only one does at a time. */
  const searches: (() => boolean)[] = [];
  return {
    roads,
    searches,
    get crowded(): boolean {
      return crowded;
    },
    /** The squad says so in each step, before its cars drive. */
    crowd(now: boolean): void {
      crowded = now;
      clock += 1;
    },
    wayFor: (player: Place, spread: number): WayField => {
      const last = known.get(spread);
      if (last?.place.x === player.x && last.place.z === player.z) return last.way;
      const goals = lanesOf(player, spread);
      // The search over all lanes is the dearest part of a step. For many cars it waits for wayAge, or
      // until the player is on other lanes: before that only the last piece of the way has changed.
      const young = crowded && last && clock - last.found < steps(POLICE.wayAge) ? last : undefined;
      const lanes = young?.way.goals;
      const same = goals.size === lanes?.size && [...goals.keys()].every((lane) => lanes.has(lane));
      const kept = same ? young : undefined;
      const way = kept ? { cost: kept.way.cost, goals } : roads.wayTo(goals);
      known.set(spread, { place: { x: player.x, z: player.z }, way, found: kept?.found ?? clock });
      return way;
    },
  };
}

export type PoliceOffice = ReturnType<typeof createPoliceOffice>;

/** `maxSpeed` is the top speed of this car: see POLICE.cars (REQ-061). */
export function createPoliceDriver(
  world: PoliceWorld,
  office: PoliceOffice = createPoliceOffice(world.graph),
  maxSpeed: number = POLICE.maxSpeed,
) {
  const { graph } = world;
  const { roads, wayFor, searches } = office;
  const laneAt = (index: number) => graph.lanes[index] as Lane;
  let clock = 0;
  let unit: Unit | undefined;
  let field: WayField = roads.wayTo(new Map());
  /** The entry of POLICE.playerLanes that it belongs to. */
  let spread: number = POLICE.playerLanes[0];
  let planAt = 0;
  let placeAt = 0;
  /** The step in which it began to drive off. */
  let leftAt: number | undefined;

  const isFree = (at: Pose, margin = 0) => clearOfWalls(world.grid(), at, margin);

  const searching = () => unit?.detour !== undefined;
  searches.push(searching);
  /** Another car of the chase searches now, so this one waits with its own search. */
  const othersSearch = () => searches.some((other) => other !== searching && other());

  /** Many cars drive behind a player who drives, too. */
  const follows = (player: Motion) => office.crowded && Math.abs(player.speed) > POLICE.catchSpeed;

  /** The start of a chase: a street place in the ring with a short way, out of view if any. */
  function findPlace(view: PoliceView, hiddenOnly: boolean): Slot | undefined {
    const { player, boxes, partners = [], canSee } = view;
    const taken = [...boxes, ...partners];
    const places = roads
      .ring(player.x, player.z, POLICE.spawnMin, POLICE.spawnMax)
      .map((slot) => ({ slot, way: roads.distance(field, { lane: slot.ref, s: slot.at }) }))
      .filter(
        ({ slot, way }) =>
          way < Infinity &&
          world.contains(slot.x, slot.z) &&
          taken.every((box) => between(box, slot) >= POLICE.spawnSpacing) &&
          isFree(lanePose(laneAt(slot.ref), slot.at)),
      );
    const hidden = places.filter(({ slot }) => !canSee(slot.x, slot.z));
    if (hidden.length === 0) {
      if (hiddenOnly) return undefined;
      // Everything is in view: the farthest place shows it the least.
      return places.sort((a, b) => between(b.slot, player) - between(a.slot, player))[0]?.slot;
    }
    // Another car of the chase comes from another side, so from another street if there is one.
    const sideOf = ({ x, z }: Place) => Math.atan2(x - player.x, z - player.z);
    // Many cars come from behind a player who drives: whoever meets them must turn round first, and
    // cars that turn round in one street hold each other up.
    const apart = hidden.filter(({ slot }) =>
      follows(player)
        ? Math.cos(sideOf(slot) - player.heading) * player.speed < 0
        : partners.every((other) => Math.cos(sideOf(other) - sideOf(slot)) < POLICE.otherSide),
    );
    const choice = apart.length > 0 ? apart : hidden;
    const best = Math.min(...choice.map(({ way }) => way));
    const good = choice.filter(({ way }) => way <= best + POLICE.spawnChoice);
    return good[world.pick(good.length)]?.slot;
  }

  /** Puts the car on the road, when there is a place now. */
  function place(view: PoliceView, hiddenOnly: boolean) {
    if (clock < placeAt) return;
    placeAt = clock + steps(POLICE.spawnRetry);
    for (spread of POLICE.playerLanes) {
      field = wayFor(view.player, spread);
      const slot = findPlace(view, hiddenOnly);
      if (slot) {
        putAt(slot);
        return;
      }
    }
  }

  function putAt(slot: Slot) {
    const lane = laneAt(slot.ref);
    takeOver(slot, { ...lanePose(lane, slot.at), speed: Math.min(lane.speed, maxSpeed) }, 0);
    planAt = clock + steps(POLICE.replanTime);
  }

  /** A new car, `shift` metres to the left of its place on the lane. */
  function takeOver(slot: Slot, car: Motion, shift: number) {
    unit = {
      car,
      track: { lane: slot.ref, s: slot.at },
      shift,
      direct: false,
      lead: 0,
      held: false,
      apart: false,
      facing: false,
      detour: undefined,
      detourAt: clock,
      missedUntil: 0,
      trail: undefined,
      waited: 0,
      arrived: false,
      clear: false,
      lookAt: clock,
      stalled: 0,
      holdsUp: 0,
      pressedUntil: 0,
      backing: 0,
      blocked: false,
      onward: 0,
      backCurve: 0,
      side: 0,
      turned: 0,
      least: 0,
      most: 0,
      anchor: { x: car.x, z: car.z, at: clock, turn: 0 },
    };
  }

  /** REQ-094: the car of a speed check chases from where it stands; it looks for its way at once. */
  function begin({ pose: { x, z, heading, speed }, at, shift }: ParkedCar) {
    takeOver(at, { x, z, heading, speed }, shift);
    planAt = clock;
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
  function choose({ car, track }: Unit, avoid: readonly Solid[]): LaneSpot {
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
    for (spread of POLICE.playerLanes) {
      way = wayFor(player, spread);
      if (from.some((spot) => roads.distance(way, spot) < Infinity)) return way;
    }
    return way;
  }

  /**
   * A place to drive off to that the car can get to: far from the player and closer to the
   * police car. On streets that lead nowhere else, the farthest one.
   */
  function wayOut(state: Unit, player: Place): Map<number, number> {
    const from = new Map(lanesFrom(state).map(({ lane, s }) => [lane, s]));
    const open = roads.after([...from.keys()]);
    // A place on its own lanes counts only in front of it.
    const places = (min: number, max: number) =>
      roads
        .ring(player.x, player.z, min, max)
        .filter(({ ref, at }) => open.has(ref) && at >= (from.get(ref) ?? 0));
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
    boxes: readonly Solid[],
    shift: number,
    from: number,
    to: number,
  ): Ahead | undefined {
    let found: Ahead | undefined;
    const own = legs[0] as Leg;
    // The way is never shorter than the straight line, so what is farther away is not on it.
    const here = lanePose(laneAt(own.lane), -own.start);
    const reach = Math.max(-from, to) + Math.abs(shift) + HALF_WIDTH + POLICE.sideGap + LANE_GAP;
    for (const box of boxes) {
      if (between(box, here) > reach + 2 * (box.halfLength + box.halfWidth)) continue;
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
        if (!found || gap < found.gap) found = { box, gap, speed: box.speed * Math.cos(turn) };
      }
    }
    return found;
  }

  /** True when walls and trees leave room `shift` metres to the left for the whole pass. */
  function sideIsFree(legs: readonly Leg[], shift: number): boolean {
    for (let at = CAR_LENGTH; at <= POLICE.passRange; at += CAR_LENGTH) {
      if (!isFree(beside(roads.poseAt(legs, at), shift))) return false;
    }
    return true;
  }

  /** Moves aside to pass a car when the lane beside is free, else keeps its distance to it. */
  function passTraffic(
    state: Unit,
    legs: readonly Leg[],
    boxes: readonly Solid[],
    partners: PoliceView["partners"] = [],
  ) {
    const { trafficRange, passRange, passShift, stepsPerSecond } = POLICE;
    const behind = -2 * HALF_LENGTH;
    // Many police cars drive in one queue: side by side they close the next junction.
    const others = office.crowded ? boxes.filter((box) => !partners.includes(box)) : boxes;
    const inWay = boxAhead(legs, others, 0, behind, trafficRange);
    let target = 0;
    let passes = false;
    if (inWay) {
      // On a narrow street the opposite lane is closer than the width that two cars need.
      const opposite = oppositeWidth(graph, state.track.lane, state.track.s) ?? 0;
      const width = Math.max(opposite, POLICE.passLeast);
      passes = !boxAhead(legs, boxes, width, behind, passRange) && sideIsFree(legs, width);
      if (passes) target = width;
      // It does not turn back into the car that it is beside.
      else if (inWay.gap < 0) target = state.shift;
    }
    state.shift = approach(state.shift, target, passShift / stepsPerSecond);
    const ahead = boxAhead(legs, boxes, state.shift, 0, trafficRange);
    // Many police cars that search ways round each other close the street: they queue up instead.
    const queues = office.crowded && !!ahead && partners.includes(ahead.box);
    state.held =
      !passes &&
      !queues &&
      !!ahead &&
      ahead.gap < POLICE.heldRange &&
      ahead.speed < POLICE.heldSpeed;
    if (!ahead) return undefined;
    const { speed } = state.car;
    return {
      gap: ahead.gap,
      limit: queues
        ? // One that turns off right ahead does not slow down for that.
          closeUp(speed, { gap: ahead.gap, speed: ahead.speed > 0 ? ahead.box.speed : 0 })
        : idmAcceleration(speed, maxSpeed, ahead.gap, speed - ahead.speed, PURSUIT),
    };
  }

  /**
   * True when the car fits all along the straight line to its stop before a place. The boxes
   * tested touch each other, so together they cover the whole strip.
   */
  function lineIsFree(car: Motion, to: Place, bodies: readonly Solid[], stop: number): boolean {
    const length = between(car, to) - stop;
    const heading = Math.atan2(to.x - car.x, to.z - car.z);
    const pieces = Math.max(1, Math.ceil(length / CAR_LENGTH));
    for (let i = 0; i <= pieces; i++) {
      const along = (length * i) / pieces;
      const x = car.x + Math.sin(heading) * along;
      const z = car.z + Math.cos(heading) * along;
      if (!isFree({ x, z, heading }) || !clearOfBoxes(bodies, { x, z, heading }, 0)) return false;
    }
    return true;
  }

  /** Straight at the player: close, and nothing solid in between at the last look. */
  function seesPlayer(state: Unit, view: PoliceView, bodies: readonly Solid[]): boolean {
    const { player, longer = 0 } = view;
    const stop = POLICE.stopRange + longer;
    const distance = between(state.car, player);
    // Many cars that cut the corners behind a player who drives get in each other's way.
    if (follows(player) && !state.apart) return false;
    if (distance > (state.direct ? POLICE.directKeep : POLICE.directRange)) return false;
    if (clock >= state.lookAt) {
      const { x, z, heading } = state.car;
      const soon = Math.min(POLICE.leadTime, distance / Math.max(state.car.speed, 8));
      const moves = Math.abs(player.speed) > POLICE.catchSpeed;
      // A car that comes the other way is soon behind: the lanes turn the police car round.
      const toCar = Math.atan2(x - player.x, z - player.z);
      const comes = player.speed * Math.cos(player.heading - toCar) > POLICE.catchSpeed;
      const lead = (moves ? [soon, 0] : [0]).find((seconds) => {
        const to = later(player, seconds);
        const ahead = !comes && Math.cos(Math.atan2(to.x - x, to.z - z) - heading) > 0.5;
        return (ahead || !moves) && lineIsFree(state.car, to, bodies, stop);
      });
      state.clear = lead !== undefined;
      state.lead = lead ?? 0;
      state.lookAt = clock + steps(POLICE.lookTime);
    }
    return state.clear || distance <= stop;
  }

  /** The way that the car drives to a place on its lane behind the queue. */
  function spotBeyond(state: Unit, bodies: readonly Solid[]) {
    const legs = roads.legs(field, state.track, POLICE.detourAhead);
    const end = Math.min(POLICE.detourAhead, roads.distance(field, state.track));
    const clearAt = (at: number) => clearOfBoxes(bodies, roads.poseAt(legs, at), 0.5);
    let queue = false;
    for (let at = CAR_LENGTH; at < end; at += CAR_LENGTH) {
      if (!clearAt(at)) queue = true;
      else if (queue && clearAt(at + CAR_LENGTH)) return { ...roads.poseAt(legs, at), reach: 2.5 };
    }
    return { ...roads.poseAt(legs, end), reach: POLICE.offStreet };
  }

  /** What a metre costs at a place: more beside the street than on it. */
  function prices(state: Unit, goal: Place) {
    const { car, track } = state;
    const middle = { x: (car.x + goal.x) / 2, z: (car.z + goal.z) / 2 };
    const reach = between(car, goal) / 2 + POLICE.priceRange;
    // The squares of 2 m on the street: those round places every 2 m along the lanes.
    const street = new Set<number>();
    const squareOf = (x: number, z: number) => Math.round(x / 2) * 1e5 + Math.round(z / 2);
    const near = [-2, 0, 2];
    const pave = ({ x, z }: Place) => {
      for (const dx of near) for (const dz of near) street.add(squareOf(x + dx, z + dz));
    };
    for (const { ref, at } of roads.ring(middle.x, middle.z, 0, reach)) {
      for (let on = 0; on < LANE_SPACING; on += 2) pave(lanePose(laneAt(ref), at + on));
    }
    const legs = roads.legs(field, track, POLICE.detourAhead);
    for (let at = 0; at < POLICE.detourAhead; at += 2) pave(roads.poseAt(legs, at));
    return (x: number, z: number) => (street.has(squareOf(x, z)) ? 1 : POLICE.sidewalkPrice);
  }

  /** Starts the search for a way to a goal, round the walls, cars and people of this moment. */
  function startDetour(
    state: Unit,
    goal: Goal,
    reach: number,
    faces: (heading: number) => boolean,
    view: PoliceView,
  ) {
    const bodies = [...view.boxes, ...(view.partners ?? []), ...view.people].map((body) =>
      swept(body, POLICE.foresight),
    );
    const free = (pose: Pose, margin: number, size?: typeof NARROW) =>
      world.contains(pose.x, pose.z) &&
      clearOfBoxes(bodies, pose, margin, size) &&
      clearOfWalls(world.grid(), pose, margin, size);
    const open = (from: Place, to: Place) => {
      const heading = Math.atan2(to.x - from.x, to.z - from.z);
      return free({ x: (from.x + to.x) / 2, z: (from.z + to.z) / 2, heading }, 0, NARROW);
    };
    const { x, z, heading } = state.car;
    const price = prices(state, goal);
    const start = { x, z, heading };
    const search = createDetour({ start, target: goal, reach, faces, free, open, price });
    state.detour = { search, goal };
  }

  /**
   * Looks for a way off the lane: to the player when they are near and the road does not lead
   * there, else to the lane behind the queue, or back to the lane.
   */
  function seekWay(state: Unit, view: PoliceView, bodies: readonly Solid[], leaving: boolean) {
    // The chase is over, so it no longer goes to the player.
    if (leaving && state.detour?.goal.player) state.detour = undefined;
    if (leaving && state.trail?.goal.player) leaveTrail(state);
    const { car, detour, trail } = state;
    if (detour) {
      const found = detour.search.look();
      if (!found) return;
      state.detour = undefined;
      if (found === "none" && detour.goal.player) {
        state.missedUntil = clock + steps(POLICE.missedRetry);
      }
      if (found === "none") state.detourAt = clock + steps(POLICE.detourRetry);
      else {
        state.trail = { nodes: found, at: 0, goal: detour.goal };
        state.waited = 0;
      }
      return;
    }
    if (clock < state.detourAt || othersSearch()) return;
    const { player, longer = 0 } = view;
    const near = !leaving && between(car, player) <= POLICE.nearRange;
    if (trail) {
      const there = later(player, POLICE.foresight);
      if (!near || !trail.goal.player || between(trail.goal, there) <= POLICE.movedOn) return;
    }
    // A turn round on the street needs no search, unless something stops it beside its lane.
    const aside = gapTo(car, state.track);
    const stopped = state.backing > 0 && state.blocked && aside > POLICE.passLeast;
    const off = stopped || aside > POLICE.offLane;
    if (near && clock >= state.missedUntil && (state.held || state.apart || off || trail)) {
      const goal = { ...later(player, POLICE.foresight), player: true, endSpeed: 0 };
      startDetour(state, goal, POLICE.arrived + longer - 0.5, () => true, view);
    } else if (state.held || off) {
      const spot = off
        ? { ...roads.poseAt(roads.legs(field, state.track, POLICE.wayAhead), 12), reach: 3 }
        : spotBeyond(state, bodies);
      const goal = { x: spot.x, z: spot.z, player: false, endSpeed: POLICE.crawlSpeed };
      const faces = (heading: number) => Math.cos(heading - spot.heading) > 0.7;
      startDetour(state, goal, spot.reach, faces, view);
    }
  }

  /** Gives up its own way and goes on from the lane beside it. */
  function leaveTrail(state: Unit) {
    const { car } = state;
    state.trail = undefined;
    state.held = false;
    state.track = choose(state, []);
    const { offset } = nearestOnLane(laneAt(state.track.lane), car.x, car.z);
    state.shift = Math.max(-POLICE.offStreet, Math.min(POLICE.offStreet, -offset));
    planAt = clock;
  }

  /** Follows its own way, and stops before whoever gets into it. */
  function planTrail(state: Unit, bodies: readonly Solid[]): Plan | undefined {
    const { car, trail } = state;
    if (!trail) return undefined;
    const plan = followTrail(trail, car, trail.goal.endSpeed);
    state.waited = Math.abs(car.speed) < POLICE.standing ? state.waited + 1 : 0;
    if (!plan || state.waited > steps(POLICE.stallTime)) {
      leaveTrail(state);
      return undefined;
    }
    state.trail = { ...trail, at: plan.at };
    const { drive, ahead } = plan;
    const moving = bodies.map((body) => swept(body, POLICE.foresight));
    const block = ahead.find(({ pose }) => !clearOfBoxes(moving, pose, 0));
    const most = block ? brakeSpeed(block.way - 2) : Infinity;
    const speed = Math.sign(drive.speed) * Math.min(Math.abs(drive.speed), most);
    return { drive: { speed, curve: drive.curve } };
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

  /** Steers to a place; to one behind it, round the side that it began with. */
  function steerTo(state: Unit, aim: Place, speed: number): Drive {
    state.side = turnSide(asideOf(state.car, aim), state.side);
    return pursue(state.car, aim, speed, state.side);
  }

  /** The speed from which the car still stops behind the player, who may drive on. */
  function speedBehind(car: Motion, { player, longer = 0 }: PoliceView): number {
    const distance = between(car, player);
    const heading = Math.atan2(player.x - car.x, player.z - car.z);
    const away = Math.max(0, player.speed * Math.cos(player.heading - heading));
    return away + brakeSpeed(distance - POLICE.stopRange - longer);
  }

  function planDirect(state: Unit, view: PoliceView): Plan {
    const speed = Math.min(maxSpeed, speedBehind(state.car, view));
    const aim = later(view.player, state.lead);
    return { drive: steerTo(state, aim, speed), aim };
  }

  function planLanes(
    state: Unit,
    bodies: readonly Solid[],
    view: PoliceView,
    leaving: boolean,
  ): Plan {
    const { car, track } = state;
    const way = roads.distance(field, track);
    // Without a way it waits here until it can start again at a new place.
    if (way === Infinity) return { drive: STOP, noWay: true };
    // Off the street it stands while it looks for the way back: straight on there may be a wall.
    if (state.detour && gapTo(car, track) > POLICE.offStreet) return { drive: STOP, noWay: true };
    const legs = roads.legs(field, track, POLICE.wayAhead);
    // On its way back to a lane it meets no traffic of that lane yet.
    const onLane = gapTo(car, track) <= POLICE.offLane;
    const ahead = passTraffic(state, legs, onLane ? bodies : [], view.partners);
    const reach = Math.min(POLICE.aimMax, POLICE.aimBase + POLICE.aimTime * Math.abs(car.speed));
    // Behind a player who drives, the aim is not beyond the end of the way: there the lanes lead
    // anywhere. A player who is close, but far by road, is in a junction between two lanes.
    const behind = !leaving && follows(view.player);
    const lost = behind && between(car, view.player) < reach && way > 2 * POLICE.aimMax;
    const aimAt = behind ? Math.min(reach, Math.max(way, POLICE.aimBase)) : reach;
    const aim = lost ? view.player : beside(roads.poseAt(legs, aimAt), state.shift);
    const speed = Math.min(
      leaving ? POLICE.leaveSpeed : maxSpeed,
      bendSpeed((distance) => roads.poseAt(legs, distance).heading, car.speed),
      behind ? speedBehind(car, view) : brakeSpeed(way),
    );
    const drive = steerTo(state, aim, speed);
    if (!ahead) return { drive, aim };
    return { drive, aim, limit: ahead.limit, waits: ahead.gap < POLICE.stopRange };
  }

  /** Backs off when the car stands although it wants to drive, or cannot turn to its aim. */
  function backOff(state: Unit, plan: Plan, { player }: PoliceView): Plan {
    const { car } = state;
    const { drive, aim } = plan;
    if (!aim || drive.speed < POLICE.standing) {
      state.stalled = 0;
      state.backing = 0;
      return plan;
    }
    const speed = Math.abs(car.speed);
    const pressed = clock <= state.pressedUntil && speed < POLICE.crawlSpeed;
    state.stalled = pressed || speed < POLICE.standing ? state.stalled + 1 : 0;
    const stalled = state.stalled >= steps(plan.waits ? POLICE.waitTime : POLICE.stallTime);
    if (stalled) state.stalled = 0;
    state.onward = Math.max(0, state.onward - 1);
    const slow = car.speed < 1.5 * POLICE.crawlSpeed;
    // One that backs off behind a player who drives on stops the whole queue.
    const turns = mustBackOff(car, aim) && !(follows(player) && state.facing);
    if (state.backing > 0) {
      // Something behind stops it: forward again.
      state.backing = stalled ? 0 : state.backing - 1;
      if (state.backing === 0) state.onward = steps(POLICE.backTime);
    } else if (stalled || (state.onward === 0 && slow && turns)) {
      state.backing = steps(POLICE.backTime);
      state.blocked = stalled;
      state.backCurve = -(state.side || Math.sign(asideOf(car, aim))) / POLICE.turnRadius;
    }
    if (state.backing === 0) return plan;
    // While it still rolls forwards it goes on with its turn.
    const curve = car.speed > 0 ? -state.backCurve : state.backCurve;
    return { drive: { speed: -POLICE.crawlSpeed, curve }, aim };
  }

  /**
   * Moves a car out of the other police cars. It takes over their speed: a car that stops dead
   * holds up all those behind it.
   */
  function outOfPartners(car: CarState, partners: readonly (Box & Velocity)[]): CarState {
    let { x, z, speed } = car;
    const [fx, fz] = [Math.sin(car.heading), Math.cos(car.heading)];
    for (const other of partners) {
      const contact = boxContact({ ...CAR_BOX, x, z, heading: car.heading }, other);
      if (!contact) continue;
      const { nx, nz, depth } = contact;
      x += nx * (depth + APART);
      z += nz * (depth + APART);
      const into = fx * nx + fz * nz;
      const theirs = other.speed * (Math.sin(other.heading) * nx + Math.cos(other.heading) * nz);
      if (speed * into >= theirs) continue;
      const shared = theirs / into;
      speed =
        speed > 0 ? Math.max(0, Math.min(speed, shared)) : Math.min(0, Math.max(speed, shared));
    }
    return { ...car, x, z, speed };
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
    const partners = view.partners ?? [];
    const boxes = office.crowded ? view.boxes : [...view.boxes, ...partners];
    const touched = resolveCarAgainstBoxes(car, boxes, HALF_LENGTH, HALF_WIDTH);
    if (touched.hit >= 0) {
      car = collideCar(world.grid(), before, touched.car).car;
      const other = boxes[touched.hit] as Box;
      const own = touched.hit < view.boxes.length && between(other, view.player) <= POLICE.ownCar;
      if (!own) state.pressedUntil = clock + steps(POLICE.lookTime);
    }
    if (office.crowded) car = collideCar(world.grid(), before, outOfPartners(car, partners)).car;
    // It stops at people. From someone whom it touches already it may drive away, not closer. Among
    // many police cars the way out of one can lead into the next, so there it stops at them too.
    const firm = office.crowded ? [...view.people, ...partners] : view.people;
    const pushes = firm.some((body) => gapToBody(body, car) < Math.min(0, gapToBody(body, before)));
    if (pushes) car = { ...before, speed: 0 };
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
  function isStuck(state: Unit, phase: ChasePhase): boolean {
    const { car, anchor, turned, arrived } = state;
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
    if (chasing) {
      field = wayToPlayer(state, view.player);
      const { player } = view;
      const street = roads.near(player.x, player.z, POLICE.offStreet).length > 0;
      const detour = roads.distance(field, state.track) - between(state.car, player);
      const stands = Math.abs(player.speed) < POLICE.catchSpeed;
      state.apart = !street || (stands && detour > POLICE.shortCut);
    } else if (clock === leftAt || again) field = roads.wayTo(wayOut(state, view.player));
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
   * Far behind, or first in a queue that it holds up. Among many police cars it drops out when nobody
   * sees it, and another one comes closer to the player.
   */
  const isLost = ({ car, holdsUp }: Unit, { player, canSee }: PoliceView) =>
    (between(car, player) > POLICE.lostRange || holdsUp > steps(POLICE.holdUpTime)) &&
    !canSee(car.x, car.z);

  /** What the car wants in this step: straight on, its own way, or the lanes. */
  function planStep(state: Unit, phase: ChasePhase, view: PoliceView): Plan {
    const chasing = phase === "chasing";
    const { player, longer = 0 } = view;
    const bodies = [
      ...(chasing ? view.boxes.filter((box) => between(box, player) > POLICE.ownCar) : view.boxes),
      ...(view.partners ?? []),
      ...view.people,
    ];
    state.direct = chasing && seesPlayer(state, view, bodies);
    const beside = between(state.car, player) <= POLICE.arrived + longer;
    const stops = Math.abs(player.speed) < POLICE.catchSpeed;
    let plan: Plan = { drive: STOP };
    if (state.direct || phase === "caught" || (chasing && beside && stops)) {
      state.trail = undefined;
      state.detour = undefined;
      if (state.direct) plan = backOff(state, planDirect(state, view), view);
    } else {
      seekWay(state, view, bodies, !chasing);
      plan =
        planTrail(state, bodies) ?? backOff(state, planLanes(state, bodies, view, !chasing), view);
    }
    state.arrived = !plan.noWay && Math.abs(plan.drive.speed) < POLICE.standing;
    return plan;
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
    // The cars that a rammed police car calls come only out of view: others chase already.
    if (phase === "chasing" && !unit) place(view, office.crowded);
    if (unit && leftAt !== undefined && gone(unit, view, leftAt)) unit = undefined;
    if (unit && phase === "chasing" && office.crowded && isLost(unit, view)) unit = undefined;
    if (!unit) return undefined;
    const { facing } = unit;
    unit.facing = Math.abs(asideOf(unit.car, view.player)) < POLICE.passedAngle;
    // Once the player has passed it, it looks for the way back without delay.
    const passed = facing && !unit.facing;
    if (clock >= planAt || clock === leftAt || passed) replan(unit, phase, view);
    else if (office.crowded && phase === "chasing") field = wayFor(view.player, spread);
    unit.track = follow(unit);
    const plan = planStep(unit, phase, view);
    const post = move(unit, plan, view);
    const free = follows(view.player) && plan.waits !== true;
    unit.holdsUp = free && unit.car.speed < POLICE.crawlSpeed ? unit.holdsUp + 1 : 0;
    const stuck = isStuck(unit, phase) && phase === "chasing";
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
    const view = { player: { ...player, heading: 0, speed: 0 }, people: [], canSee: () => false };
    // Three cars side by side close the street, so it also looks for a way round them.
    let boxes: PoliceView["boxes"] = [];
    for (const phase of ["chasing", "leaving"] as const) {
      for (let i = 0; i < steps(POLICE.warmUpTime); i++) {
        const pose = trial.step(phase, { ...view, boxes });
        if (!pose || boxes.length > 0) continue;
        const { x, z } = later({ ...pose, speed: 1 }, POLICE.warmUpGap);
        const across = [-3, 0, 3].map((shift) => beside({ x, z, heading: pose.heading }, shift));
        boxes = across.map((at) => ({ ...at, ...CAR_BOX, speed: 0 }));
      }
    }
  }

  return { step, begin, warmUp };
}

export type PoliceDriver = ReturnType<typeof createPoliceDriver>;
