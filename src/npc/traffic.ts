// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Traffic cars on the lane graph: car following with the intelligent driver model, give way
 * at junctions (higher road class first, else right before left), traffic lights, and
 * braking for people and the player. On top of it each car has a small state machine
 * (REQ-028): it passes a standing obstacle on the opposite lane. When its driver honks, and at whom,
 * is in horns.ts (REQ-078).
 */
import { ALL_SHAPES } from "../cars/carShapes";
import type { Blockages } from "./blockage";
import { boxGap, circleOutOfBox, type Box } from "../cars/collision";
import { GEARS, type Gear } from "../cars/streetVehicles";
import {
  lanePose,
  nearestOnLane,
  trafficShares,
  type Lane,
  type Pose,
  type RoadGraph,
} from "./graph";
import { IDM, idmAcceleration } from "./idm";
import { longPose, placeFrom } from "./longWays";
import { SMALL, createTrafficGrid } from "./trafficGrid";
import { turnLength, turnPose, type Turn } from "./turnRound";

/** What a traffic car does (REQ-028). */
export type CarState = "drive" | "follow" | "wait" | "pass" | "honk" | "turn";

/** A pass beside its lane: how far to the side it goes and where it turns back. */
export interface Pass {
  /** Metres to the left; negative on the right side. */
  readonly width: number;
  /** Distance along the own lane where the car turns back to its lane. */
  until: number;
  /** It goes round a standing thing (REQ-059), so it goes on over the next lanes of the route. */
  readonly onward?: true;
  /** It leads over the ground beside the road, or close to a thing: the car drives slowly. */
  readonly slow?: true;
  /** There is room only for a car that moves sideways nearly on the spot. */
  readonly creeps?: true;
  /** Where the car stood when it chose this way, and the name of the way among those from there. */
  readonly from?: string;
  readonly name?: string;
  /** A wall has held it for long on this way: it goes on all the same, as it cannot stand there for good. */
  scrapes?: true;
}

export interface TrafficCar {
  readonly id: number;
  lane: number;
  /** Distance of the car centre along its lane in m. */
  s: number;
  /** m/s */
  speed: number;
  /** The lanes the car will take after its current one. */
  route: number[];
  /** Index into ALL_SHAPES. */
  readonly variant: number;
  /**
   * REQ-103: only a long vehicle has it: the lanes behind its middle on which its rear still is, the last
   * one at the end.
   */
  trail?: number[];
  /** The lane that it has come from. */
  came?: number | undefined;
  /** Paint colour as sRGB hex. */
  readonly paint: number;
  /** Seconds spent waiting at a stop line. */
  waited: number;
  /** Seconds left standing still after a crash. */
  stalled: number;
  /**
   * The junction node this car has claimed: set when it decides to drive in, at the latest
   * where it can still stop, and cleared once it has left the junction (REQ-026 (5), (6)).
   */
  reserved?: number | undefined;
  /** REQ-026: the junction it has claimed has lights: cars whose ways do not meet share it. */
  byLight?: boolean;
  /** The number of the car this one stands and waits for, and the seconds that it has stood so. */
  waitsFor?: number | undefined;
  stood: number;
  state: CarState;
  /** Distance to the left of the lane centre in m (passing). */
  shift: number;
  /** Sideways speed in m/s, positive to the left. */
  drift: number;
  /** REQ-028: how far (rad) it is turned out of its lane while it moves sideways. */
  lean?: number;
  pass?: Pass | undefined;
  /** Seconds standing behind a standing obstacle (a wreck or the player's parked car). */
  blocked: number;
  /** REQ-028: it turns round, because nobody gets through ahead. */
  turn?: Turn | undefined;
  /** REQ-028: the way that it needs on the lane of those who come: whoever still can lets it go first. */
  asksWay?: Pass | undefined;
  /** REQ-028: seconds that it has stood before a blockage or behind it: whoever has the most goes first. */
  yields?: number;
  /** REQ-028: seconds until it looks again for a way round a thing or a place to turn round. */
  looks?: number;
  /** REQ-073: for so many steps in a row another car looked while this one wanted to. */
  passedOver?: number;
  /** REQ-073: what the walls let through where it stands now. */
  walls?: Walls;
  /** REQ-028: seconds that it has stood because of a blocked street, also in the queue there. */
  jammed?: number;
  /** REQ-028: seconds that somebody has kept it from going on beside its lane. */
  held?: number;
  /** REQ-028: who or what has kept it from that for long. */
  against?: Obstacle | undefined;
  /** REQ-026: seconds that the car has stood with the player on foot right before it. */
  barred?: number;
  /** Seconds left in the honk state (REQ-078). */
  honking: number;
  /** 1 while the driver flashes the headlights with a long honk, else 0 (REQ-078). */
  flash?: number;
  /** REQ-091: seconds that the car has stood for people in its way. */
  yielded?: number;
  /** REQ-091: it has stood long enough: who has not started to cross lets it go first. */
  asks?: boolean;
}

/** The answers of the walls at one place, by way, and for how many looks they still count. */
interface Walls {
  readonly place: string;
  readonly lane: number;
  readonly s: number;
  /** So many of the outlines of `waysOver` are clear of them. */
  readonly ways: Map<string, number>;
  /** The ways that it has tried from here and that did not move it. */
  readonly tried: Set<string>;
  looks: number;
}

/** Something to brake for: a person or the player, as a circle. */
export interface Obstacle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** True for the player (the player's car or the walker): cars honk at them. */
  readonly player?: boolean;
  /** Speed in m/s (signed); an obstacle slower than 0.5 m/s stands. */
  readonly speed?: number;
  /** A car-shaped obstacle: its box sets the width it takes on a lane. */
  readonly box?: {
    readonly heading: number;
    readonly halfLength: number;
    readonly halfWidth: number;
  };
  /** The car this obstacle stands for, which does not brake for itself. */
  readonly owner?: number;
  /** REQ-028: no body, but the end of the way that this car needs; one that only asks for it does not have it yet. */
  readonly keeps?: "has" | "asks";
  /** Only with `keeps`: the heading of that car there. Who drives the same way follows it. */
  readonly bound?: number;
  /** Stops the car's forward travel at contact, even if it appeared too close to brake. */
  readonly stopAtContact?: boolean;
  /** REQ-039: a thrown car off its lane; once it stands, cars pass it as any wreck. */
  readonly wreck?: boolean;
  /** REQ-091: only people have it: where they walk or look, 0 faces +z. */
  readonly heading?: number;
  /** How fast a person walks now in m/s; a usual pace without it. */
  readonly pace?: number;
  /** True while a person is on a crossing, not at the kerb: a car can tell when they are out of its way. */
  readonly crosses?: boolean;
}

export type LightState = "red" | "amber" | "green" | "off";

/**
 * The traffic light state for cars arriving at a junction node (by OSM node ID) with the
 * given heading. The street-life module provides the real one.
 */
export type TrafficLightState = (nodeId: number, heading: number) => LightState;

/** No traffic lights anywhere: the fallback without street life. */
export const lightsOff: TrafficLightState = () => "off";

export interface TrafficInput {
  readonly obstacles: readonly Obstacle[];
  readonly trafficLightState: TrafficLightState;
  /** An integer in [0, count), from the seeded random numbers. */
  pick: (count: number) => number;
  /** REQ-103: the lanes that each long type takes (longWays.ts); all of them without it. */
  readonly longWays?: ReadonlyMap<number, ReadonlySet<number>> | undefined;
  /** Returns something when a house, a tree or a parked car is in the way of a move (REQ-059). */
  wall?: (from: Pose, to: Pose & Partial<Box>) => object | undefined;
  /**
   * REQ-091: for how many steps the car decides now. 0: it only rolls on in this step, because it has
   * decided for this one before. Without it every car decides in every step.
   */
  beat?: (car: TrafficCar, pose: Pose) => number;
  /**
   * REQ-028: what the drivers know of blocked streets. With it they also stop so far before a thing that
   * they can steer round it. Without it each one finds out alone.
   */
  readonly blockages?: Blockages | undefined;
}

/** How far ahead a car looks for cars, stop lines and obstacles, in m. */
const LOOKAHEAD = 70;
// REQ-091 (first guesses, to be tuned).
/** A car passes somebody who walks beside it with this much room (m) ... */
const SIDE_ROOM = 0.1;
/** ... who comes nearer by less than this (m/s) ... */
const SIDE_DRIFT = 0.3;
/** ... at this speed (m/s), about 11 km/h. */
const BESIDE_SPEED = 3;
/** It tests in steps of this length (m) whether its body turns over them. */
const SWEEP_STEP = 0.25;
/** The pace (m/s) of somebody whose pace is not known. */
const USUAL_PACE = 1.4;
/** A car watches the people on a crossing this far (m) to each side of the lane centre. */
const CROSSING_REACH = 4;
/** They must come into its way this long (s) after its front has passed them ... */
const GAP_AFTER = 0.5;
/** ... or be out of it this long (s) before it gets there. */
const GAP_BEFORE = 1;
/** A car that has stood this long (s) for people asks for its turn ... */
const ASK_SECONDS = 3;
/** ... and has it when it drives faster than this (m/s): then people wait for it anyway. */
const MOVES = 1;
/** A car checks the junction ahead from this distance. */
const STOP_CHECK = 45;
/** Cars this close to a junction on a lane with right of way are taken into account. */
const YIELD_REACH = 30;
/** A car waiting this close to its stop line counts even when it stands still. */
const WAITING_REACH = 8;
/** People and the player closer than this to the lane centre are in the way. */
const LANE_HALF_WIDTH = 1.3;
/** After this many seconds at a stop line a car gives up waiting for its turn (deadlock). */
const PATIENCE = 4;
/** At green, cars pass each other when the middles of their ways stay their widths and this (m) apart. */
const PASSING_ROOM = 0.6;
/** The middles of two ways are compared in steps of this length (m). */
const WAY_STEP = 0.5;
/** A way that bends by more than this (rad) to the left is a left turn. */
const LEFT_TURN = Math.PI / 6;
/** Traffic comes towards a car when their ways differ from opposite ones by less than 45 degrees. */
const OPPOSITE = -Math.SQRT1_2;
/** Braking used to decide whether a car can still stop for a light, in m/s². */
const STOP_BRAKING = 4;
/** Bumper gap (m) that a car keeps to the car or the stop line ahead when it stands. */
const STAND_GAP = 2;
/** Spare road (m) that a car wants behind it, so that it stands clear of the last junction. */
const STAND_SPARE = 0.5;
/** Who has waited longer than this (s) gets the next place on the link behind the junction. */
const LONG_WAIT = 45;
/** Cars that wait for each other in a circle this long (s) need one that goes first (> PATIENCE). */
const CIRCLE_SECONDS = 7;
/** A car that goes first out of a circle of waiting cars keeps this far (m) from the others ... */
const SQUEEZE_GAP = 0.2;
/** ... at every place this far (m) apart on its way. */
const SQUEEZE_STEP = 0.5;
/** A car claims the junction when it could no longer stop this many steps later. */
const CLAIM_STEPS = 2;
/** Braking used to slow down for slower lanes ahead, in m/s². */
const ANTICIPATION = 1.5;

// REQ-028 (A-25: first guesses, to be tuned).
/** A car blocked this long (s) by a standing obstacle passes it when it can. */
export const BLOCKED_PASS_SECONDS = 3;
/** The opposite lane must be free this far (m) ahead of the front bumper to pass. */
export const PASS_FREE_AHEAD = 40;
/** Below this speed (m/s) a car or obstacle stands. */
const STANDING = 0.5;
/** An obstacle within this bumper gap (m) of a standing car blocks it. */
const BLOCK_REACH = 8;
/** REQ-078: who stands this far (m) or less before a red light waits for it. */
export const LIGHT_REACH = 12;
/** REQ-028: a car keeps this much more room (m) before a thing on its lane, so that it can steer round it. */
const STEER_ROOM = 3;
const STEER_LEAST = 0.1;
/** From this bumper gap (m) on a car looks for the way round a thing that others have found before. */
const PLAN_REACH = 14;
/** So long (s) it stands before the thing until it also takes the ground beside the road ... */
const WIDE_AFTER = 5;
/** ... at most this far (m) beside its lane ... */
const WIDE_ROOM = 6;
/** ... at this speed (m/s), and with this room (m) between its side and what stands there. */
const WIDE_SPEED = 3.5;
const SLOW_ROOM = 0.15;
const MORE_ROOM = [0, 0.4, 0.8, 1.2, 1.6, 2];
/** ... and so far (m) it stays beside its lane behind a thing, where something stands at the kerb there. */
const MORE_WAY = [0, 6];
/** It looks for people on its way up to this distance (m); farther on, it stops when it comes there. */
const PEOPLE_NEAR = 25;
/** It looks for a way so many times per second: that costs time. */
const LOOKS = 4;
/** REQ-073: for so many looks a standing car remembers what the walls let through: 5 s. */
const WALL_LOOKS = 20;
/**
 * REQ-073: after so many questions to the walls no car begins a new way in this step, as many of them would
 * hold up the picture. It goes on in the next one.
 */
const WALL_TESTS = 60;
/** REQ-073: a car keeps what the walls told it while it creeps by less than this (m). */
const SAME_PLACE = 0.5;
/** So long (s) a car has to get going on a new way before it looks for another one. */
const GET_GOING = 1;
/** After so long (s) it asks those who come towards it to let it go first ... */
const ASK_WAY = 4;
/** ... who do so when they can stop like this (m/s²). */
const YIELD_BRAKING = 2.5;
/** Who has found no gap for so long (s) says that the street is closed. */
const NO_GAP = 20;
/** This far (m) before the end of an open street a car slows down to this speed (m/s) and turns round. */
const TURN_REACH = 45;
const TURN_APPROACH = 3;
/** It turns with this speed (m/s) and one of these radii (m), with this room (m) round it. */
const TURN_SPEED = 2;
const TURN_RADII = [4.5, 3.6, 2.8];
/** It first drives back so far (m) where it stands too close to something, or between two things. */
const TURN_BACKS = [0, 4, 8, 12];
const TURN_ROOM = 0.15;
/** The way is tested each so many metres: where the car changes direction, less than the room is left out. */
const TURN_STEP = 0.25;
/** While it turns it looks so far (m) ahead. */
const TURN_LOOK = 0.8;
/** It keeps its arc free with a place each so many metres. */
const ARC_STEP = 2;
/** The lane that comes back is this far (m) away at least, and so long (m) after the turn. */
const TURN_WIDTH = 0.5;
const TURN_ONWARDS = 5;
/** Who comes must be able to stop so far (m) before the turning car. */
const TURN_CLEAR = 10;
/** A passing car keeps this far (m) from who is beside it. */
const TOUCH_ROOM = 0.15;
/** In one step it turns by so much (rad) at most, or the picture would show a jerk. */
const MOST_LEAN = 0.1;
/** At a kink of its lane an outline may cut into another one so far (m), or the car would stand there. */
const SCRAPE = 0.05;
/** So much (m) nearer counts as nearer: less is only rounding. */
const NEARER = 1e-6;
/** Cars with so much (m) between them do not touch in one step. */
const FAR_APART = 4;
/** After so long (s) a car that cannot go on beside its lane goes back to it. */
const GIVE_UP = 5;
/** Sideways speed (m/s) when moving over to the opposite lane and back. */
const SHIFT_SPEED = 1.5;
/** Gap (m) kept to the passed obstacle before turning back. */
const PASS_GAP = 3;
/** ... and on a slow way, which is tested for its whole length. */
const SLOW_GAP = 0.5;
/** A car goes round a thing with this much more room (m) than it needs. */
const DODGE_MARGIN = 0.05;
/** So far (m) it leaves its lane and the opposite one: there is no road farther out. */
const DODGE_ROOM = 0.5;
/** A road with a lane each way has at least this much room (m) to the left of a lane. */
const DODGE_LEFT = 1.4;
/** It needs this many metres to come back for each metre beside its lane. */
const DODGE_RETURN = 4;
/** On the street of a car a vehicle drives away from it when it heads less than 15 degrees aside. */
const DRIVES_AWAY = Math.cos(Math.PI / 12);
/** A car that waits at a stop line stands at most this far (m) before it. */
const STOP_GAP = 3;
/** A way beside a thing is tested in steps of this time (s) or length (m), with this room (m). */
const SWEEP_SECONDS = 0.2;
const SWEEP_WAY = 0.5;
const SWEEP_ROOM = 0.05;
/** So near (m) a car comes to the thing before it is beside it. */
const SWEEP_LEAD = 1;
/** The speed (m/s) of a car that somebody holds up on its way. */
const SWEEP_CREEP = 0.5;
/** The opposite lane centre is this far (m) to the left, at most. */
const OPPOSITE_REACH = 8;
/** Cars whose centres are this far (m) apart sideways do not follow each other. */
const SIDE_CLEAR = 2;
/** Oncoming cars stop this far (m) beyond the point where a passing car turns back. */
const RESERVE_AHEAD = 12;
/** Cars do not turn into a dead end shorter than this (m): two of them would block each other. */
const STUB_LENGTH = 15;
/** The most a car turns (rad) while it moves sideways. */
const MAX_TURN = 0.35;
/** REQ-103: ... and a long vehicle, whose ends swing far out. */
const LONG_TURN = 0.12;
/** So much more room (m) its ends need beside another car where their ways meet. */
const SWING = 1;
/** Half the length (m) of the longest usual car; what is longer has a trail. */
export const USUAL_HALF = 2.45;
/** Its rear is out of a junction this far (m) behind it. */
const REAR_ROOM = 0.5;
/** One who drives at least this fast (m/s) past the same thing is followed. */
const FOLLOWED = 2;
/** A leading car within this bumper gap (m) is followed. */
const FOLLOW_REACH = 40;

export function halfLength(car: TrafficCar): number {
  return (ALL_SHAPES[car.variant]?.length ?? 0) / 2;
}

function halfWidth(car: TrafficCar): number {
  return (ALL_SHAPES[car.variant]?.width ?? 0) / 2;
}

/** The car at its place, as other cars go round it. */
function bodyOf(car: TrafficCar, { x, z, heading }: Pose) {
  const box = { heading, halfLength: halfLength(car), halfWidth: halfWidth(car) };
  return { x, z, radius: box.halfLength, box, owner: car.id };
}

function laneAt(graph: RoadGraph, index: number): Lane {
  return graph.lanes[index] as Lane;
}

/** Per graph, the turn links that lead into a dead end too short to turn round in. */
const stubLinks = new WeakMap<RoadGraph, ReadonlySet<number>>();

function stubsOf(graph: RoadGraph): ReadonlySet<number> {
  let stubs = stubLinks.get(graph);
  if (!stubs) {
    /**
     * True when every way on from the lane leads back to the node `from` within `room` metres. A
     * node may cut the dead end in two.
     */
    const isStub = (at: number, from: number, room: number): boolean => {
      const { length, next, node } = laneAt(graph, at);
      const ways = next.flatMap((turn) => laneAt(graph, turn).next);
      return (
        length < room &&
        next.length > 0 &&
        ways.every((on) => laneAt(graph, on).node === from || isStub(on, node, room - length))
      );
    };
    const intoStub = ({ junction, node, next }: Lane) =>
      junction && next.length > 0 && next.every((at) => isStub(at, node, STUB_LENGTH));
    stubs = new Set(graph.lanes.flatMap((lane, index) => (intoStub(lane) ? [index] : [])));
    stubLinks.set(graph, stubs);
  }
  return stubs;
}

/**
 * The lanes after this one that a car takes: a stub or a street that is closed only where there is no
 * other way. A long vehicle leaves the lanes `longWays` only where none of them goes on, as after a crash
 * (REQ-103).
 */
function waysOn(
  graph: RoadGraph,
  car: TrafficCar,
  { next }: Lane,
  longWays?: ReadonlySet<number>,
  blockages?: Blockages,
): readonly number[] {
  const stubs = stubsOf(graph);
  const long = car.trail && longWays ? next.filter((turn) => longWays.has(turn)) : [];
  const open = long.length > 0 ? long : next.filter((turn) => !stubs.has(turn));
  const known = open.length > 0 ? open : next;
  const through = blockages?.any ? known.filter((turn) => !blockages.isShut(turn)) : known;
  return through.length > 0 ? through : known;
}

/**
 * Adds lanes to the route until it reaches past the lookahead or a dead end. A busy street is chosen
 * more often (REQ-026).
 */
export function extendRoute(
  graph: RoadGraph,
  car: TrafficCar,
  pick: (count: number) => number,
  longWays?: ReadonlySet<number>,
  blockages?: Blockages,
) {
  let last = laneAt(graph, car.route.at(-1) ?? car.lane);
  let ahead = laneAt(graph, car.lane).length - car.s;
  for (const index of car.route) ahead += laneAt(graph, index).length;
  const shares = trafficShares(graph);
  const shareOf = (index: number) => shares[index] as number;
  while (ahead < LOOKAHEAD + 20 && last.next.length > 0) {
    const ways = waysOn(graph, car, last, longWays, blockages);
    let left = pick(ways.reduce((sum, way) => sum + shareOf(way), 0));
    const index = ways.find((way) => (left -= shareOf(way)) < 0) ?? 0;
    car.route.push(index);
    last = laneAt(graph, index);
    ahead += last.length;
  }
}

export function createCar(
  graph: RoadGraph,
  start: Pick<TrafficCar, "id" | "lane" | "s" | "speed" | "variant" | "paint">,
  pick: (count: number) => number,
  longWays?: ReadonlySet<number>,
): TrafficCar {
  const car: TrafficCar = {
    ...start,
    route: [],
    waited: 0,
    stalled: 0,
    stood: 0,
    state: "drive",
    shift: 0,
    drift: 0,
    blocked: 0,
    honking: 0,
  };
  if (halfLength(car) > USUAL_HALF) car.trail = [];
  extendRoute(graph, car, pick, longWays);
  return car;
}

/** REQ-103: the place of a long vehicle: both axles are on the lanes. */
function poseOfLong(graph: RoadGraph, car: TrafficCar, trail: readonly number[]): Pose {
  const behind = trail.map((at) => laneAt(graph, at));
  const lanes = [...behind, ...[car.lane, ...car.route].map((at) => laneAt(graph, at))];
  const start = behind.reduce((sum, { length }) => sum + length, 0);
  // After a crash it can join the traffic where no lane is behind it yet.
  return longPose(lanes, start + car.s, GEARS[car.variant] as Gear, placeFrom);
}

/** The car's place: on its lane, moved `shift` metres to the left while it passes. */
export function carPose(graph: RoadGraph, car: TrafficCar): Pose {
  const { trail, turn: round, lean = 0 } = car;
  if (round) return turnPose(round, round.done);
  if (!trail && car.shift !== 0) {
    const place = placeAhead(stretches(graph, car), 0, car.shift);
    return { ...place, heading: place.heading + lean };
  }
  const pose = trail ? poseOfLong(graph, car, trail) : lanePose(laneAt(graph, car.lane), car.s);
  if (car.shift === 0 && lean === 0) return pose;
  // The left-hand normal of the heading (sin h, cos h) is (cos h, -sin h).
  return {
    x: pose.x + Math.cos(pose.heading) * car.shift,
    z: pose.z - Math.sin(pose.heading) * car.shift,
    heading: pose.heading + lean,
  };
}

/** How far (rad) a car turns to the side while it moves sideways like this (m/s). */
function turnOf({ trail }: TrafficCar, drift: number, speed: number) {
  const most = trail ? LONG_TURN : MAX_TURN;
  return Math.min(most, Math.max(-most, Math.atan2(drift, Math.max(speed, 1))));
}

/** The rectangle that the car takes at a pose. */
export function boxAt(car: TrafficCar, { x, z, heading }: Pose): Box {
  return { x, z, heading, halfLength: halfLength(car), halfWidth: halfWidth(car) };
}

/** True when less than `room` m are between two boxes. Most are far apart, which is cheap to see. */
function isWithin(one: Box, other: Box, room: number) {
  const far = one.halfLength + one.halfWidth + other.halfLength + other.halfWidth + room;
  if ((one.x - other.x) ** 2 + (one.z - other.z) ** 2 > far * far) return false;
  return boxGap(one, other) < room;
}

/** From this speed (m/s) on, people stay out of the way on which a creeping car stops (m/s²). */
const CREEP_SPEED = 1;
const CREEP_BRAKING = 2.5;
/** One that has asked for its turn gets so much of the way ahead (m), also while it stands. */
const ASK_ROOM = 1.5;

/**
 * REQ-028: what people keep out of. A car that creeps over the ground beside the road comes where people
 * walk and wait, so they also leave it the way on which it can stop.
 */
export function boxForPeople(car: TrafficCar, pose: Pose): Box {
  const box = boxAt(car, pose);
  if (!car.pass?.slow) return box;
  const asks = (car.yielded ?? 0) > ASK_SECONDS;
  const stops = car.speed > CREEP_SPEED ? car.speed ** 2 / (2 * CREEP_BRAKING) : 0;
  const more = Math.max(stops, asks ? ASK_ROOM : 0) / 2;
  return {
    ...box,
    x: pose.x + more * Math.sin(pose.heading),
    z: pose.z + more * Math.cos(pose.heading),
    halfLength: box.halfLength + more,
  };
}

/** The rectangle around a lane in the ground plane. */
interface Bounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

const laneBounds = new WeakMap<Lane, Bounds>();

/** The rectangle around a lane, worked out once per lane. */
function boundsOf(lane: Lane): Bounds {
  let bounds = laneBounds.get(lane);
  if (!bounds) {
    bounds = {
      minX: Math.min(...lane.xs),
      maxX: Math.max(...lane.xs),
      minZ: Math.min(...lane.zs),
      maxZ: Math.max(...lane.zs),
    };
    laneBounds.set(lane, bounds);
  }
  return bounds;
}

/** True when the obstacle is too far from the lane to be in the way of a car on it. */
function clearOf({ minX, maxX, minZ, maxZ }: Bounds, obstacle: Obstacle, shift: number) {
  const { x, z, radius, box } = obstacle;
  const reach = box ? Math.max(radius, Math.hypot(box.halfLength, box.halfWidth)) : radius;
  const margin = LANE_HALF_WIDTH + Math.abs(shift) + reach;
  return x < minX - margin || x > maxX + margin || z < minZ - margin || z > maxZ + margin;
}

interface Stretch {
  readonly index: number;
  readonly lane: Lane;
  readonly bounds: Bounds;
  /** Distance from the car centre to the start of the lane (negative for its own lane). */
  readonly start: number;
  /** For its own lane: the one before it. */
  readonly came?: Lane | undefined;
}

function stretches(graph: RoadGraph, car: TrafficCar): Stretch[] {
  const own = laneAt(graph, car.lane);
  const came = car.came === undefined ? undefined : laneAt(graph, car.came);
  const path: Stretch[] = [
    { index: car.lane, lane: own, bounds: boundsOf(own), start: -car.s, came },
  ];
  let start = own.length - car.s;
  for (const index of car.route) {
    if (start > LOOKAHEAD) break;
    const lane = laneAt(graph, index);
    path.push({ index, lane, bounds: boundsOf(lane), start });
    start += lane.length;
  }
  return path;
}

/**
 * REQ-103: the distance (m) to the rear of a long vehicle that has turned off, but whose rear is still on
 * the way of the car; undefined when it is on none of these lanes.
 */
function rearOnWay(graph: RoadGraph, other: TrafficCar, path: readonly Stretch[]) {
  // Nearly every car is short and has none: this runs for each pair of cars in each step.
  if (!other.trail) return undefined;
  let back = halfLength(other) - other.s;
  let rear: number | undefined;
  for (const at of other.trail.toReversed()) {
    const { length } = laneAt(graph, at);
    const stretch = path.find(({ index }) => index === at);
    if (stretch) rear = stretch.start + Math.max(0, length - back);
    back -= length;
  }
  return rear;
}

/** How far (m) apart sideways they are; one that comes back to its lane is already behind those there. */
function sideGap(car: TrafficCar, other: TrafficCar) {
  const apart = Math.abs(other.shift - car.shift);
  const { until = Infinity } = car.pass ?? {};
  // It also needs room behind who is there already.
  const comesBack = car.s >= until || (other.lane === car.lane && other.s > until);
  return comesBack ? Math.min(apart, Math.abs(other.shift)) : apart;
}

/** So far (m) apart sideways the two do not follow each other: less where one creeps past the other. */
const clearBeside = (car: TrafficCar, other: TrafficCar) =>
  car.pass?.slow && other.stalled > 0 ? bandOf(car, car.pass) + halfWidth(other) : SIDE_CLEAR;

/** The bumper gap, speed and car of the nearest car ahead on the route. */
function leader(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  path: readonly Stretch[],
) {
  let gap = Infinity;
  let speed = 0;
  let found: TrafficCar | undefined;
  for (const other of cars) {
    if (other === car || other.turn) continue;
    // Nearly every pair is on its lanes: this runs for each pair in each step.
    const isAside = car.shift !== 0 || other.shift !== 0;
    if (isAside && sideGap(car, other) >= clearBeside(car, other)) continue;
    for (const { index, start } of path) {
      if (other.lane !== index) continue;
      if (index === car.lane && other.s <= car.s) break;
      const distance = start + other.s - halfLength(car) - halfLength(other);
      if (distance < gap) {
        gap = distance;
        speed = other.speed;
        found = other;
      }
      break;
    }
    const rear = rearOnWay(graph, other, path);
    if (rear === undefined || rear <= 0 || rear - halfLength(car) >= gap) continue;
    gap = rear - halfLength(car);
    speed = other.speed;
    found = other;
  }
  return { gap, speed, car: found };
}

function canStop(car: TrafficCar, distance: number) {
  return car.speed ** 2 / (2 * STOP_BRAKING) <= distance + 0.5;
}

/** How long (s) a car waits for the right of way of others; a little different for each car. */
function patienceOf(car: TrafficCar) {
  return PATIENCE + (car.id % 4) * 0.7;
}

/** The road (m) that a car needs on a link to stand there clear of the junction behind it. */
function standLength(car: TrafficCar) {
  return 2 * halfLength(car) + STAND_GAP + STAND_SPARE;
}

/**
 * True when the car has claimed the junction `node`: the one it drives into, and each one
 * after it that a link too short to stand on leads to. It crosses these in one go.
 */
function holds(graph: RoadGraph, car: TrafficCar, node: number) {
  if (car.reserved === undefined || car.reserved === node) return car.reserved === node;
  for (const index of [car.lane, ...car.route]) {
    const lane = laneAt(graph, index);
    if (lane.junction || lane.node === car.reserved) continue;
    if (lane.length >= standLength(car)) return false;
    if (lane.node === node) return true;
  }
  return false;
}

/** The lanes that the car takes in one go after the approach `index`, up to a link to stand on. */
function wayThrough(graph: RoadGraph, car: TrafficCar, index: number) {
  const lanes = [car.lane, ...car.route];
  const way = lanes.slice(lanes.indexOf(index) + 1);
  const end = way.findIndex((at) => {
    const { junction, length } = laneAt(graph, at);
    return !junction && length >= standLength(car);
  });
  return end < 0 ? way : way.slice(0, end + 1);
}

/**
 * True when the other car drives ahead of this one on the same way, past the junction after the
 * approach `index`. It has its way out, so this car may follow it. At the end of a street the way
 * may turn round and cross that junction again: then the other car must be past it again too.
 */
function drivesAhead(graph: RoadGraph, car: TrafficCar, other: TrafficCar, index: number) {
  if (other.speed < STANDING) return false;
  const { node } = laneAt(graph, index);
  const way = wayThrough(graph, car, index);
  const last = way.findLastIndex(
    (at) => laneAt(graph, at).junction && laneAt(graph, at).node === node,
  );
  return way.indexOf(other.lane) > Math.max(0, last);
}

/** Per graph, the least distance (m) between the middles of two links, by the numbers of both. */
const linkGaps = new WeakMap<RoadGraph, Map<number, number>>();

function linkGap(graph: RoadGraph, one: number, two: number): number {
  let gaps = linkGaps.get(graph);
  if (!gaps) linkGaps.set(graph, (gaps = new Map<number, number>()));
  const [a, b] = one < two ? [one, two] : [two, one];
  const key = a * graph.lanes.length + b;
  let gap = gaps.get(key);
  if (gap === undefined) {
    gap = Infinity;
    const [first, second] = [laneAt(graph, a), laneAt(graph, b)];
    for (let s = 0; s < first.length + WAY_STEP; s += WAY_STEP) {
      const { x, z } = lanePose(first, s);
      const near = lanePose(second, nearestOnLane(second, x, z).s);
      gap = Math.min(gap, Math.hypot(x - near.x, z - near.z));
    }
    gaps.set(key, gap);
  }
  return gap;
}

/** The link that the car takes, or is on, over the junction `node`. */
function linkOver(graph: RoadGraph, car: TrafficCar, node: number) {
  return [car.lane, ...car.route].find((at) => {
    const lane = laneAt(graph, at);
    return lane.junction && lane.node === node;
  });
}

/**
 * True when the ways of the two cars over the junction `node` come too close for both at once. One that
 * is over it already, but not clear of it, counts too.
 */
function waysMeet(graph: RoadGraph, car: TrafficCar, other: TrafficCar, node: number) {
  const own = linkOver(graph, car, node);
  const theirs = linkOver(graph, other, node);
  // The way of a car can end before the junction: nobody knows then how far apart they are.
  if (own === undefined || theirs === undefined) return true;
  const swing = car.trail || other.trail ? SWING : 0;
  return linkGap(graph, own, theirs) < halfWidth(car) + halfWidth(other) + PASSING_ROOM + swing;
}

/** True when the car turns left over the junction after the approach `index`. */
function turnsLeft(graph: RoadGraph, car: TrafficCar, index: number) {
  const last = wayThrough(graph, car, index).at(-1) as number;
  const lane = laneAt(graph, index);
  const turn = lanePose(laneAt(graph, last), 0).heading - lanePose(lane, lane.length).heading;
  return Math.atan2(Math.sin(turn), Math.cos(turn)) > LEFT_TURN;
}

/**
 * REQ-026: at green, the car that comes towards one that turns left and crosses its way. One that
 * stands for another car lets it pass, so the two never wait for each other. At a busy street the row of
 * those cars never ends: one that has waited long goes next, and they see its claim of the junction.
 */
function oncoming(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  index: number,
  lights: TrafficLightState,
) {
  if (car.waited > LONG_WAIT || !turnsLeft(graph, car, index)) return undefined;
  const lane = laneAt(graph, index);
  const own = lanePose(lane, lane.length).heading;
  // The street after the turn ends at the next junction, which the car does not cross yet.
  const links = wayThrough(graph, car, index).map((at) => laneAt(graph, at));
  const nodes = links.filter(({ junction }) => junction).map(({ node }) => node);
  return cars.find((other) => {
    const at = laneAt(graph, other.lane);
    if (at.junction || !nodes.includes(at.node) || at.length - other.s > YIELD_REACH) return false;
    const { heading } = lanePose(at, at.length);
    if (Math.cos(heading - own) > OPPOSITE) return false;
    if (other.speed < STANDING && other.waitsFor !== undefined) return false;
    return (
      lights(graph.nodeIds[at.node] as number, heading) === "green" &&
      !turnsLeft(graph, other, other.lane) &&
      waysMeet(graph, car, other, at.node)
    );
  });
}

/**
 * The car that would make this one stand in a junction after the approach `index`: the last
 * one on a full link behind it, or one that holds the junction after a link too short to stand on.
 */
function noWayOut(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  index: number,
  green: boolean,
): TrafficCar | undefined {
  for (const at of wayThrough(graph, car, index)) {
    const lane = laneAt(graph, at);
    if (lane.junction) continue;
    if (lane.length >= standLength(car)) return fullLink(graph, cars, car, at, index);
    const holder = cars.find((other) => {
      if (other === car) return false;
      const { junction, node } = laneAt(graph, other.lane);
      const inside = other.lane === at || (junction && node === lane.node);
      // Most cars are elsewhere, so this comes before the questions that cost more.
      if (!inside && !holds(graph, other, lane.node)) return false;
      if (drivesAhead(graph, car, other, index) || queuesBehind(graph, car, other, at))
        return false;
      if (green && other.lane !== at && !waysMeet(graph, car, other, lane.node)) return false;
      return car.waited <= patienceOf(car) || !getsPast(graph, cars, car, other);
    });
    if (holder) return holder;
  }
  return undefined;
}

/**
 * REQ-026: a car from another street that has waited long for a place on the link `at`: it gets the
 * next one, or a busy street would fill the link again and again. Two that have both waited long do
 * not wait for each other, and nobody keeps a place for one who cannot come: a thing or the player on
 * foot is in its way, or in that of a car before it. Who has claimed a junction drives on: a car that
 * stood in it would keep everybody there.
 */
function waitsLonger(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  at: number,
): TrafficCar | undefined {
  if (car.waited > LONG_WAIT || car.reserved !== undefined) return undefined;
  return cars.find(
    (other) =>
      other.waited > LONG_WAIT &&
      other.lane !== car.lane &&
      wayThrough(graph, other, other.lane).includes(at) &&
      !cars.some((one) => one.lane === other.lane && (isStuck(one) || isBarred(one, other))),
  );
}

/**
 * The last car on the link `at` when it leaves no room for this one, also counting cars ahead, or the
 * one that gets the only place there.
 */
function fullLink(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  at: number,
  index: number,
) {
  let last: TrafficCar | undefined;
  let packed = laneAt(graph, at).length;
  let rear = Infinity;
  for (const other of cars) {
    const onLink = other !== car && other.lane === at;
    if (!onLink && !(other.route.includes(at) && drivesAhead(graph, car, other, index))) continue;
    // Cars that still roll close up to the ones ahead; a standing one stays where it is.
    packed -= 2 * halfLength(other) + STAND_GAP;
    if (onLink && other.speed < STANDING) rear = Math.min(rear, other.s - halfLength(other));
    if (!last || !onLink || other.s < last.s) last = other;
  }
  const room = Math.min(packed, rear) - standLength(car);
  if (last && room < 0) return last;
  const longer = waitsLonger(graph, cars, car, at);
  return longer && room < 2 * halfLength(longer) + STAND_GAP ? longer : undefined;
}

/**
 * True when the other car comes to the junction after `index` behind this one, on the same way. It
 * cannot get past, so its claim of the junction must not hold this car: both would stand for good.
 */
function queuesBehind(graph: RoadGraph, car: TrafficCar, other: TrafficCar, index: number) {
  if (other.lane === car.lane) return other.s < car.s;
  const { node } = laneAt(graph, index);
  const lanes = [other.lane, ...other.route];
  const end = lanes.findIndex(
    (at) => !laneAt(graph, at).junction && laneAt(graph, at).node === node,
  );
  return lanes[end] === index && lanes.slice(0, end + 1).includes(car.lane);
}

/**
 * The car that keeps this one out of the junction after `index`, whatever the right of way is. With a
 * `green` light those whose ways do not meet drive at the same time (REQ-026).
 */
function heldBy(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  index: number,
  green: boolean,
): TrafficCar | undefined {
  const { node } = laneAt(graph, index);
  const patient = car.waited <= patienceOf(car);
  const holder = cars.find((other) => {
    if (other === car) return false;
    // A car crossing the junction from another approach keeps it busy.
    const at = laneAt(graph, other.lane);
    const crosses = at.junction && at.node === node && at.from !== index;
    // First come, first served: another car has claimed this junction. A crashed car that
    // holds its claim is passed once the waiting car has run out of patience.
    const claims =
      !crosses &&
      holds(graph, other, node) &&
      (other.stalled === 0 || patient) &&
      !queuesBehind(graph, car, other, index) &&
      !drivesAhead(graph, car, other, index);
    if (!crosses && !claims) return false;
    if (green && !waysMeet(graph, car, other, node)) return false;
    return patient || !getsPast(graph, cars, car, other);
  });
  return holder ?? noWayOut(graph, cars, car, index, green);
}

/** True when the car touches no other one on its way through the junction after `index`. */
function wayClear(graph: RoadGraph, cars: readonly TrafficCar[], car: TrafficCar, index: number) {
  const lanes = [car.lane, ...car.route];
  const way = lanes.slice(0, lanes.indexOf(index) + 3);
  // It follows the cars ahead on its own way as always.
  const others = cars.filter((other) => other !== car && !way.includes(other.lane));
  const boxes = others.map((other) => boxAt(other, carPose(graph, other)));
  let from = car.s;
  for (const [k, at] of way.entries()) {
    const lane = laneAt(graph, at);
    // On the link behind the junction, until the rear of the car is out of it.
    const to = k > 0 && !lane.junction ? Math.min(lane.length, halfLength(car)) : lane.length;
    for (let s = from; s <= to; s += SQUEEZE_STEP) {
      const here = boxAt(car, lanePose(lane, s));
      if (boxes.some((box) => isWithin(here, box, SQUEEZE_GAP))) return false;
    }
    from = 0;
  }
  return true;
}

/**
 * True when the cars wait for each other in a circle that starts and ends at `car`, all of them
 * for longer than CIRCLE_SECONDS: one of them must go first, or they would stand there for good.
 */
function inCircle(cars: readonly TrafficCar[], car: TrafficCar) {
  const seen = new Set<TrafficCar>();
  let at: TrafficCar | undefined = car;
  while (at && at.stood > CIRCLE_SECONDS && !seen.has(at)) {
    seen.add(at);
    const next: number | undefined = at.waitsFor;
    if (next === car.id) return true;
    at = cars.find(({ id }) => id === next);
  }
  return false;
}

const isStuck = (car: TrafficCar) => car.blocked > BLOCKED_PASS_SECONDS && !car.pass;
/** True when the player on foot keeps this car, and so the other one on the same lane, from driving. */
const isBarred = (car: TrafficCar, other: TrafficCar) =>
  (car.barred ?? 0) > BLOCKED_PASS_SECONDS && car.s >= other.s;

/**
 * REQ-059: true when the other car has broken down, stands behind a thing that it cannot go round, or
 * queues behind such a car, and this car gets past it on its way over the junction. Waiting for it could last
 * for ever.
 */
function getsPast(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  other: TrafficCar,
) {
  if (other.speed >= STANDING) return false;
  const held =
    other.stalled > 0 ||
    cars.some((one) => isStuck(one) && (one.lane === other.lane || one.lane === other.route[0]));
  if (!held) return false;
  const body = bodyOf(other, carPose(graph, other));
  return !stretches(graph, car).some(({ lane, bounds, start }) => {
    if (clearOf(bounds, body, 0)) return false;
    const { s, offset } = nearestOnLane(lane, body.x, body.z);
    if (start + s <= 0) return false;
    return Math.abs(offset) <= roomBeside(car, body, lanePose(lane, s).heading);
  });
}

/**
 * The light for the car at the end of the approach `index`. Where it has none, the first one of the
 * junctions that the car crosses in the same go counts.
 */
function lightFor(graph: RoadGraph, car: TrafficCar, index: number, lights: TrafficLightState) {
  for (const at of [index, ...wayThrough(graph, car, index)]) {
    const lane = laneAt(graph, at);
    if (lane.junction || (at !== index && lane.length >= standLength(car))) continue;
    const light = lights(graph.nodeIds[lane.node] ?? -1, lanePose(lane, lane.length).heading);
    if (light !== "off") return light;
  }
  return "off";
}

/** Why a car must stop at the end of its approach lane: a light, or another car. */
interface Hold {
  readonly by?: TrafficCar;
}

/** What makes the car stop at the end of the approach lane `index`; undefined when it may go. */
function mustStop(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  index: number,
  distance: number,
  lights: TrafficLightState,
): Hold | undefined {
  const lane = laneAt(graph, index);
  if (!canStop(car, distance - halfLength(car))) return undefined;
  // It crosses the junctions that it holds in one go: the light before the first one counts.
  const inside = holds(graph, car, lane.node);
  const light = inside ? "off" : lightFor(graph, car, index, lights);
  if (light === "red" || light === "amber") return {};
  // Those who drive in together at green also share the inner nodes of the junction.
  const green = inside ? car.byLight === true : light === "green";
  const holder =
    heldBy(graph, cars, car, index, green) ??
    (green ? oncoming(graph, cars, car, index, lights) : undefined);
  if (holder) return { by: holder };
  if (inside || car.waited > patienceOf(car)) return undefined;
  const first = cars.find((other) => {
    if (!lane.yieldTo.includes(other.lane)) return false;
    // The front counts: that of a long vehicle is farther from its middle.
    const longer = Math.max(0, halfLength(other) - USUAL_HALF);
    const remaining = laneAt(graph, other.lane).length - other.s - longer;
    return remaining < YIELD_REACH && (other.speed > 0.5 || remaining < WAITING_REACH);
  });
  return first && { by: first };
}

/** The stop line ahead, and the car that keeps this one there; Infinity when it may go on. */
function stopLine(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  path: readonly Stretch[],
  lights: TrafficLightState,
  dt: number,
): Hold & { readonly end: number } {
  const free = { end: Infinity };
  let first = true;
  for (const { index, lane, start } of path) {
    if (lane.junction) continue;
    const end = start + lane.length;
    if (end > STOP_CHECK || lane.next.length === 0) return free;
    // One on its way round a thing claims the junction before it drives off. It may turn red since.
    const isRed = () => ["red", "amber"].includes(lightFor(graph, car, index, lights));
    if (car.pass && first && holds(graph, car, lane.node) && canStop(car, end - halfLength(car)))
      if (isRed()) endClaim(car);
    if (car.reserved !== lane.node) {
      // One that has broken down holds nobody whose way leads round it.
      const isPast = car.pass && car.s + end < car.pass.until;
      const others = isPast ? cars.filter(({ stalled }) => stalled === 0) : cars;
      const hold = mustStop(graph, others, car, index, end, lights);
      // The first car of a waiting circle whose way is clear goes, whatever others have claimed.
      const goes = first && hold?.by && inCircle(cars, car) && wayClear(graph, cars, car, index);
      if (hold && !goes) return { ...hold, end };
      // Claim the junction at the last step where the car can still stop. Until then it keeps
      // checking the give-way rules; a car that comes later sees the claim while it can stop.
      const late = !canStop(car, end - halfLength(car) - car.speed * dt * CLAIM_STEPS);
      if (goes || (first && late)) {
        // The inner nodes of a junction have no light of their own: the mark stays until it is out.
        car.byLight ||= lightFor(graph, car, index, lights) !== "off";
        car.reserved = lane.node;
      }
    }
    // Behind a junction that it holds the car already brakes for the next one.
    if (!holds(graph, car, lane.node)) return free;
    first = false;
  }
  return free;
}

/** Half the width (m) of the way that a car needs: less when it creeps past a thing. */
const bandOf = (car: TrafficCar, pass?: Pick<Pass, "slow">) =>
  pass?.slow ? halfWidth(car) + SLOW_ROOM : LANE_HALF_WIDTH;

/** So far (m) beyond the end of a lane something still counts as beside it: outside a bend. */
const BEYOND_END = 1;

/** True for something before the start of this lane or behind its end: it is beside another one. */
function isBeyond(lane: Lane, s: number, obstacle: Obstacle) {
  const { x, z, heading } = lanePose(lane, s);
  const along = (obstacle.x - x) * Math.sin(heading) + (obstacle.z - z) * Math.cos(heading);
  return Math.abs(along) > obstacle.radius + BEYOND_END;
}

/** Half the width (m) an obstacle takes across a lane with the given heading. */
function sideReach(obstacle: Obstacle, heading: number) {
  const box = obstacle.box;
  if (!box) return obstacle.radius;
  const turn = box.heading - heading;
  return box.halfLength * Math.abs(Math.sin(turn)) + box.halfWidth * Math.abs(Math.cos(turn));
}

/** From middle to middle, this much room (m) a car needs beside a standing one. */
function roomBeside(car: TrafficCar, body: Obstacle, heading: number) {
  return halfWidth(car) + sideReach(body, heading) + DODGE_MARGIN;
}

/** True when the obstacle is in the way of a car `shift` metres left of the lane centre. */
function inTheWay(
  lane: Lane,
  hit: { s: number; offset: number },
  obstacle: Obstacle,
  shift: number,
  band = LANE_HALF_WIDTH,
) {
  const side = Math.abs(hit.offset + shift) - band;
  // Most obstacles are circles: only a box needs the lane heading.
  if (side > obstacle.radius && !obstacle.box) return false;
  if (side <= 0) return true;
  return side <= sideReach(obstacle, lanePose(lane, hit.s).heading);
}

/** REQ-091: the people of this step. Each step fills it again. */
const grid = createTrafficGrid(CROSSING_REACH);

/** What the car found on its way so far. */
interface Found {
  gap: number;
  contactGap: number;
  obstacle?: Obstacle;
  /** Of two at the same distance the first one in the list counts. */
  index: number;
  /** REQ-091: the bumper gap to the nearest person whom the car passes slowly. */
  beside: number;
}

const isPerson = ({ heading, box, player }: Obstacle) =>
  heading !== undefined && !box && player !== true;

/** The time (s) that a car needs for the next `distance` metres when nothing holds it. */
function timeFor(speed: number, distance: number) {
  const a = IDM.maxAcceleration;
  return (Math.sqrt(speed * speed + 2 * a * distance) - speed) / a;
}

/** The places of one car on its way in this step, SWEEP_STEP apart: the same for all people near it. */
let swept: { path?: readonly Stretch[]; shift: number; places: Pose[] } = { shift: 0, places: [] };

/** So near (m) a car beside its lane comes to people: between two places its body swings a little farther. */
const BESIDE_ROOM = 0.05;

/** How far (m) the car may go on its way until its body, as it turns, comes over somebody near it. */
function sweptAt(
  car: TrafficCar,
  path: readonly Stretch[],
  { x, z, radius }: Obstacle,
  distance: number,
): number | undefined {
  const [long, wide] = [halfLength(car), halfWidth(car)];
  const reach = long + radius;
  if (swept.path !== path || swept.shift !== car.shift)
    swept = { path, shift: car.shift, places: [] };
  // Beside its lane a car comes to a place in a bend earlier or later than the lane does.
  const [spare, room] = car.shift === 0 ? [0, 0] : [LOOKAHEAD, BESIDE_ROOM];
  const first = Math.max(0, Math.floor((distance - reach - spare) / SWEEP_STEP));
  const last = distance + reach + 2 * Math.abs(car.shift);
  for (let step = first; step * SWEEP_STEP <= last; step++) {
    const at = step * SWEEP_STEP;
    const place = (swept.places[step] ??= placeAhead(path, at, car.shift));
    const [sin, cos] = [Math.sin(place.heading), Math.cos(place.heading)];
    const [dx, dz] = [x - place.x, z - place.z];
    const along = Math.max(0, Math.abs(dx * sin + dz * cos) - long);
    const aside = Math.max(0, Math.abs(dx * cos - dz * sin) - wide);
    if (Math.hypot(along, aside) < radius + room) return at;
  }
  return undefined;
}

/** How fast (m/s) a car drives `gap` m before somebody whom it passes slowly. */
const speedBefore = (gap: number) =>
  Math.sqrt(BESIDE_SPEED ** 2 + 2 * ANTICIPATION * Math.max(0, gap));

/**
 * REQ-091: what a person ahead means for the car. Beside its way they only slow it down. On a
 * crossing they stop it unless the gap is long enough: they come only after it, or are gone before.
 */
function meetPerson(
  car: TrafficCar,
  path: readonly Stretch[],
  { lane, start }: Stretch,
  person: Obstacle,
  hit: { s: number; offset: number },
): "stops" | "slows" | "free" {
  const { x, z, radius, heading = 0, pace = USUAL_PACE, crosses } = person;
  const side = hit.offset + car.shift;
  const aside = Math.abs(side);
  const inBand = aside <= LANE_HALF_WIDTH + radius;
  // Most people are on a sidewalk and stay there.
  if (!inBand && !crosses) return "free";
  const place = lanePose(lane, hit.s);
  /** How fast (m/s) they walk to the right of the lane, and towards its centre. */
  const across = pace * Math.sin(place.heading - heading);
  const nearing = side > 0 ? -across : across;
  const ahead = start + hit.s - halfLength(car);
  const touch = halfWidth(car) + radius;
  const body = touch + SIDE_ROOM;
  // The front has passed somebody beside the car, so it cannot run into them any more.
  const passed = ahead < 0 && aside >= touch;
  if (passed || (aside >= body && nearing <= SIDE_DRIFT)) {
    if (!inBand) return "free";
    return sweptAt(car, path, person, start + hit.s) === undefined ? "slows" : "stops";
  }
  // Who stands here is in the way: no car is wider than the band.
  if (!crosses || pace === 0) return "stops";
  // Beyond the end of this stretch the next one tells how far aside they are.
  const beyond = (x - place.x) * Math.sin(place.heading) + (z - place.z) * Math.cos(place.heading);
  if (Math.abs(beyond) > LANE_HALF_WIDTH + radius) return "free";
  const gap = Math.max(0, ahead - radius);
  const comes = Math.max(0, aside - body) / Math.abs(across);
  const leaves = (body + Math.sign(nearing) * aside) / Math.abs(across);
  const isPast = timeFor(car.speed, gap + 2 * radius);
  return comes > isPast + GAP_AFTER || leaves < timeFor(car.speed, gap) - GAP_BEFORE
    ? "free"
    : "stops";
}

/** True for the end of the way of a car that drives with this heading, too. */
const sameWay = ({ bound }: Obstacle, heading: number) =>
  bound !== undefined && Math.cos(bound - heading) > SAME_WAY;

/**
 * REQ-059: true when a car that keeps to its lane touches a thing beside a bend with its outline. Then it
 * is in the way, although it lies beside no lane.
 */
function cutsInto(car: TrafficCar, path: readonly Stretch[], thing: Obstacle, distance: number) {
  const { x, z, radius, box } = thing;
  const reach = halfLength(car) + radius;
  if (car.pass || distance > reach + PLAN_REACH || !canGoRound(thing)) return false;
  for (let at = Math.max(0, distance - reach); at <= distance + reach; at += SWEEP_WAY) {
    const here = boxAt(car, placeAhead(path, at, car.shift));
    if (box ? boxGap(here, { x, z, ...box }) < 0 : circleOutOfBox(x, z, radius, here)) return true;
  }
  return false;
}

/** Notes the obstacle when it is in the way on this stretch. Returns true when it needs no other one. */
function meet(
  car: TrafficCar,
  path: readonly Stretch[],
  stretch: Stretch,
  obstacle: Obstacle,
  index: number,
  found: Found,
): boolean {
  const { lane, bounds, start } = stretch;
  // Most people are on a sidewalk away from the route: a cheap test spares the exact one.
  const person = isPerson(obstacle);
  const spare = obstacle.crosses ? CROSSING_REACH - LANE_HALF_WIDTH : 0;
  if (clearOf(bounds, obstacle, Math.abs(car.shift) + spare)) return false;
  const hit = nearestOnLane(lane, obstacle.x, obstacle.z);
  const distance = start + hit.s;
  const isAhead =
    person ||
    (inTheWay(lane, hit, obstacle, car.shift, bandOf(car, car.pass)) &&
      !isBeyond(lane, hit.s, obstacle));
  if (!isAhead && !cutsInto(car, path, obstacle, distance)) return false;
  // Somebody who walks beside its rear: they walk on soon, so the car can wait for them.
  const behind = distance <= 0;
  const slow = person && car.pass?.slow === true;
  const looks = slow || (behind && person && obstacle.pace !== 0);
  const swept = looks ? sweptAt(car, path, obstacle, distance) : undefined;
  if (behind && swept === undefined) return false;
  const carFront = distance - halfLength(car);
  // REQ-028: beside its lane, in a bend, the lanes do not tell how near a car is to people.
  let free = slow && swept !== undefined ? swept : carFront - obstacle.radius;
  if (person && !behind && swept === undefined) {
    const effect = meetPerson(car, path, stretch, obstacle, hit);
    if (effect === "slows") found.beside = Math.min(found.beside, free);
    if (effect !== "stops") return false;
  }
  if (obstacle.stopAtContact) {
    const lanePoint = lanePose(lane, hit.s);
    const { heading } = lanePoint;
    const along =
      (obstacle.x - lanePoint.x) * Math.sin(heading) +
      (obstacle.z - lanePoint.z) * Math.cos(heading);
    const reach = sideReach(obstacle, heading + Math.PI / 2);
    // A projection clamped to a lane endpoint may be far from the cloth.
    if (Math.abs(along) > reach) return false;
    free = carFront + along - reach;
    // A car already over the cloth when it unfolds can clear it.
    if (free < -1e-8) return true;
    found.contactGap = Math.min(found.contactGap, Math.max(0, free));
  }
  if (sameWay(obstacle, lanePose(lane, hit.s).heading)) return false;
  // Whoever cannot stop any more, or goes round something, does not give way.
  const stops = car.speed ** 2 / (2 * YIELD_BRAKING);
  if (obstacle.keeps === "asks" && (car.pass || free < stops)) return false;
  if (free < found.gap || (free === found.gap && index < found.index)) {
    found.gap = free;
    found.obstacle = obstacle;
    found.index = index;
  }
  return true;
}

/**
 * Bumper gap to the nearest obstacle, and to the first obstacle that limits forward travel. Something
 * else stops the car after `enough` m, so an obstacle farther away does not matter and may be left out.
 */
function obstacleGap(
  car: TrafficCar,
  pose: Pose,
  path: readonly Stretch[],
  obstacles: readonly Obstacle[],
  enough: number,
): Found {
  const found: Found = { gap: Infinity, contactGap: Infinity, index: Infinity, beside: Infinity };
  const half = halfLength(car);
  /** Something of this radius on a stretch that starts `start` m ahead can still be the nearest. */
  const matters = (start: number, radius: number) =>
    start - half - radius <= Math.min(found.gap, enough);
  const counts = ({ x, z, owner }: Obstacle) =>
    owner !== car.id && (x - pose.x) ** 2 + (z - pose.z) ** 2 <= LOOKAHEAD * LOOKAHEAD;
  // The grid knows the lanes, but not the way of a car beside its lane.
  const inLane = car.shift === 0;
  for (const index of inLane ? grid.wide : obstacles.keys()) {
    const obstacle = obstacles[index] as Obstacle;
    if (!counts(obstacle)) continue;
    for (const stretch of path) {
      if (!obstacle.stopAtContact && !matters(stretch.start, obstacle.radius)) break;
      if (meet(car, path, stretch, obstacle, index, found)) break;
    }
  }
  if (!inLane) return found;
  // The stretches come in their order, so somebody on a later one is never nearer than on this one.
  for (const stretch of path) {
    if (!matters(stretch.start, SMALL)) break;
    // REQ-073: nobody farther behind the car than its own length can touch it, and nobody matters
    // who is beyond the place where it stops anyway.
    const [from, to] = [-half - SMALL, Math.min(found.gap, enough) + half + SMALL];
    const { lane, start } = stretch;
    for (const index of grid.near(lane, pose, LOOKAHEAD, from - start, to - start)) {
      const obstacle = obstacles[index] as Obstacle;
      if (counts(obstacle)) meet(car, path, stretch, obstacle, index, found);
    }
  }
  return found;
}

interface Opposite {
  readonly lane: number;
  readonly s: number;
  readonly width: number;
}

/** The lanes are looked at in pieces of this length (m). */
const PIECE = 10;
/** Per graph, what is beside each piece. */
const opposites = new WeakMap<RoadGraph, Map<number, Opposite | undefined>>();
/** It may end this far (m) before the car or begin so far behind it, as at a junction. */
const OPPOSITE_ENDS = 6;

/** The nearest lane beside a place that runs the other way; undefined on a one-way road. */
function oppositeOf(graph: RoadGraph, laneIndex: number, s: number): Opposite | undefined {
  let known = opposites.get(graph);
  if (!known) opposites.set(graph, (known = new Map<number, Opposite | undefined>()));
  // The answer goes by the piece, not by who asks first.
  const piece = Math.max(0, Math.round(s / PIECE));
  const key = piece * graph.lanes.length + laneIndex;
  if (known.has(key)) return known.get(key);
  const pose = lanePose(laneAt(graph, laneIndex), piece * PIECE);
  let found: Opposite | undefined;
  graph.lanes.forEach((other, index) => {
    if (index === laneIndex || other.junction) return;
    const { minX, maxX, minZ, maxZ } = boundsOf(other);
    const [aside, along] = [
      Math.max(minX - pose.x, pose.x - maxX),
      Math.max(minZ - pose.z, pose.z - maxZ),
    ];
    if (aside > OPPOSITE_REACH || along > OPPOSITE_REACH) return;
    const hit = nearestOnLane(other, pose.x, pose.z);
    // Seen from the opposite lane, this car is on its left (a negative offset).
    const width = -hit.offset;
    if (width <= 0 || width > OPPOSITE_REACH || width >= (found?.width ?? Infinity)) return;
    const at = lanePose(other, hit.s);
    if (Math.cos(at.heading - pose.heading) > -0.9) return;
    // A lane in line with this one that has ended long before is not beside it.
    if (Math.hypot(at.x - pose.x, at.z - pose.z) > Math.hypot(width, OPPOSITE_ENDS)) return;
    found = { lane: index, s: hit.s, width };
  });
  known.set(key, found);
  return found;
}

/** The distance (m) to the centre of the opposite lane, to the left of the car; undefined without one. */
export const oppositeWidth = (graph: RoadGraph, laneIndex: number, s: number) =>
  oppositeOf(graph, laneIndex, s)?.width;

/** Where something is on the way of a car: the distance (m) from its middle, and the side. */
interface OnWay {
  readonly distance: number;
  /** Metres to the right of the lane centre. */
  readonly offset: number;
  readonly heading: number;
}

/** Every stretch of the way that passes the obstacle within `shift` metres beside the lane. */
function onWay(path: readonly Stretch[], obstacle: Obstacle, shift: number): OnWay[] {
  return path.flatMap(({ lane, bounds, start }) => {
    if (clearOf(bounds, obstacle, shift)) return [];
    const { s, offset } = nearestOnLane(lane, obstacle.x, obstacle.z);
    if (isBeyond(lane, s, obstacle)) return [];
    return [{ distance: start + s, offset, heading: lanePose(lane, s).heading }];
  });
}

/** The place on the lanes `distance` metres ahead of the car, or behind it as far as the lane before. */
function onLanes(path: readonly Stretch[], distance: number): Pose {
  const own = path[0] as Stretch;
  const { came } = own;
  if (came && distance < own.start) return lanePose(came, came.length + distance - own.start);
  const { lane, start } = path.findLast(({ start }) => start <= distance) ?? own;
  return lanePose(lane, distance - start);
}

/** So far (m) before and behind a place count for the direction of the way there. */
const BEND = 2;

/**
 * The place `distance` metres ahead of the car on its route, `shift` metres to the left. REQ-028: a lane is
 * a chain of straight pieces. A car beside it would jump at each corner, by metres where it is far out. So
 * the side counts from the line between two places before and behind.
 */
function placeAhead(path: readonly Stretch[], distance: number, shift: number): Pose {
  const { x, z, heading } = onLanes(path, distance);
  if (shift === 0) return { x, z, heading };
  const [behind, before] = [onLanes(path, distance - BEND), onLanes(path, distance + BEND)];
  const side = Math.atan2(before.x - behind.x, before.z - behind.z);
  const turn = Math.atan2(Math.sin(side - heading), Math.cos(side - heading));
  return {
    x: x + Math.cos(side) * shift,
    z: z - Math.sin(side) * shift,
    // Near its lane it heads as the others do there.
    heading: heading + turn * Math.min(1, Math.abs(shift)),
  };
}

const stands = ({ speed = 0 }: Obstacle) => Math.abs(speed) < STANDING;
/** What a car goes round: a wreck, what lies on the street, and the player's parked car. */
const canGoRound = (obstacle: Obstacle) =>
  stands(obstacle) && (obstacle.wreck === true || (obstacle.player === true && !!obstacle.box));

/** On which side a car goes round, how far (m) at most, and half its length. */
interface Dodge {
  readonly side: 1 | -1;
  readonly most: number;
  readonly half: number;
  /** Half the width of the way that it needs. */
  readonly band: number;
  /** The gap (m) to the thing behind it when it turns back. */
  readonly gap: number;
  /** From the middle of the car to the far end of the thing (m). */
  readonly least: number;
}

/**
 * REQ-059: the way round the blocking thing on one side, and round everything that lies beside it,
 * such as the other pieces of a trunk. Undefined when it leads off the road.
 */
function wayRound(
  path: readonly Stretch[],
  blocking: Obstacle,
  things: readonly Obstacle[],
  { side, most, half, band, gap, least }: Dodge,
): Pick<Pass, "width" | "until"> | undefined {
  const reach = most + DODGE_MARGIN;
  // Each thing is in the way of a shift between -right and left.
  const met = things.flatMap((thing) =>
    onWay(path, thing, reach).map(({ distance, offset, heading }) => {
      const across = sideReach(thing, heading) + DODGE_MARGIN;
      const middle = -side * offset;
      const isIn = (half: number, shift: number) =>
        middle + half + across > 0 && middle - half - across < shift;
      return {
        ...{ thing, from: distance - thing.radius, to: distance + thing.radius },
        far: middle + band + across,
        needsRoom: (shift: number) => isIn(band, shift),
        /** Also what the car only passes close to: there it stays on this way. */
        isBeside: (shift: number) => isIn(LANE_HALF_WIDTH, shift),
      };
    }),
  );
  let [width, until] = [0, least + gap + half];
  for (let grown = true; grown;) {
    grown = false;
    for (const { thing, far, needsRoom, isBeside, from, to } of met) {
      // Before a thing that is nearer than this to the end of the way it would stand, and never turn back.
      if (to < -half || (thing !== blocking && from > until + half + STAND_GAP + STAND_SPARE))
        continue;
      // Clear of it on the whole way over to that side and back.
      if (!isBeside(width)) continue;
      const wider = needsRoom(width) ? Math.max(width, far) : width;
      const longer = Math.max(until, to + gap + half);
      grown ||= wider > width || longer > until;
      [width, until] = [wider, longer];
    }
    if (width > most) return undefined;
  }
  return { width: side * width, until };
}

/**
 * How fast (m/s) an obstacle comes towards a car that drives with this heading. A person has no
 * known direction. A thrown or sliding car may point anywhere, so it counts with its whole speed.
 */
function closing({ speed = 0, box, wreck }: Obstacle, heading: number) {
  if (!box || wreck) return speed;
  return -speed * Math.cos(box.heading - heading);
}

/** The time (s) that a standing car needs for the first `distance` metres of its way. */
function wayTime(path: readonly Stretch[], distance: number, most = Infinity) {
  const acceleration = IDM.maxAcceleration;
  const limits = path.filter(({ start }) => start < distance).map(({ lane }) => lane.speed);
  // It speeds up until it has the lowest limit on this way, as in a street at walking pace.
  const speed = Math.min(most, Math.sqrt(2 * acceleration * distance), ...limits);
  return distance / speed + speed / (2 * acceleration);
}

/**
 * REQ-059: true when a vehicle that may not stop, the player's or a police car, could come to a car
 * at `pose` from `reach` metres away. The straight line counts: no street is shorter, and so the
 * car also sees whom its own route does not lead to. Streets wind, so the heading says little. Only
 * one that drives away on the street of the car does not count.
 */
function comesNear(pose: Pose, { x, z, radius, speed = 0, box, wreck }: Obstacle, reach: number) {
  const [dx, dz] = [pose.x - x, pose.z - z];
  const distance = Math.hypot(dx, dz);
  if (!box || distance - radius > reach) return false;
  const nearer = Math.sign(speed) * (dx * Math.sin(box.heading) + dz * Math.cos(box.heading));
  const aside = Math.abs(dx * Math.cos(pose.heading) - dz * Math.sin(pose.heading));
  return wreck === true || nearer > -DRIVES_AWAY * distance || aside > OPPOSITE_REACH;
}

/** Who keeps a car from its way round a thing: one who comes towards it and can wait, or somebody else. */
type Busy = "comes" | "stays";

/** Who is on the way beside the thing or comes towards it; undefined while it is free. */
function whoIsThere(
  car: TrafficCar,
  pose: Pose,
  path: readonly Stretch[],
  way: Pass,
  placed: readonly Placed[],
  obstacles: readonly Obstacle[],
): Busy | undefined {
  const { width, until, slow } = way;
  const band = bandOf(car, way);
  const half = halfLength(car);
  const end = until + half;
  const back = end + DODGE_RETURN * Math.abs(width);
  let comes = false;
  for (const other of placed) {
    if (other.car === car) continue;
    const body = bodyOf(other.car, other.pose);
    const length = body.radius;
    const moving = other.car.speed >= STANDING;
    // They have stood there for longer than this car: now it is their turn.
    const isNext =
      (width > 0 || slow) && other.car.blocked === 0 && (other.car.yields ?? 0) > (car.yields ?? 0);
    for (const at of onWay(path, body, width)) {
      // A way that leads beyond them crosses theirs. On a narrow road only who drives there matters: one
      // that stands is as near on the own lane.
      const crosses =
        slow &&
        at.offset * width < 0 &&
        (moving || Math.abs(at.offset) > LANE_HALF_WIDTH) &&
        Math.abs(at.offset) < Math.abs(width);
      const beside = crosses ? 0 : Math.abs(at.offset + width);
      const room = roomBeside(car, body, at.heading);
      if (beside > (moving ? band + 1 : room)) continue;
      const oncoming = Math.cos(other.pose.heading - at.heading) < 0;
      const apart = Math.abs(at.offset);
      // The car that queues behind it follows it, and it follows one that drives on ahead.
      if (!oncoming && at.distance < 0 && apart < LANE_HALF_WIDTH) continue;
      if (!oncoming && at.distance > 0 && other.car.speed >= FOLLOWED) continue;
      // On its own lane the car would meet it at this distance too, or on a narrow road closer
      // than a car is wide.
      if (oncoming && (beside >= apart || (!moving && apart < room))) continue;
      // Whether the car touches one that stands beyond the end of a slow way shows its outline.
      const behind = slow && !moving ? end : back;
      const near = isNext ? back + 3 * RESERVE_AHEAD : behind;
      const far = oncoming && moving ? Math.max(near, half + PASS_FREE_AHEAD) : near;
      if (at.distance + length < -half || at.distance - length > far) continue;
      // Who asks for the way while it is the turn of others would only hold them.
      if (!oncoming || other.car.turn || other.car.stalled > 0 || isNext) return "stays";
      comes = true;
    }
  }
  // Traffic stops for a passing car (RESERVE_AHEAD), but the player and the police may not. So they
  // must be farther away than they come in the time that the car needs to go round and back.
  const most = slow && WIDE_SPEED;
  const time = wayTime(path, until, most) + (2 * Math.abs(width)) / SHIFT_SPEED;
  const stays = obstacles.some((obstacle) => {
    if (obstacle.owner === car.id || obstacle.keeps === "asks") return false;
    // Those cars count above.
    if (obstacle.owner !== undefined && !obstacle.keeps) return false;
    if (sameWay(obstacle, pose.heading)) return false;
    const pace = Math.abs(obstacle.speed ?? 0);
    if (width > 0 && pace >= STANDING && comesNear(pose, obstacle, back + pace * time)) return true;
    return onWay(path, obstacle, width).some(({ distance, offset, heading }) => {
      const room = band + sideReach(obstacle, heading);
      // One that goes round a thing or turns round keeps all from its place to that end, also where this
      // car comes back to its lane.
      if (obstacle.keeps) {
        const [from, to] = [Math.min(0, width) - room, Math.max(0, width) + room];
        const isMine = -offset >= from && -offset <= to;
        const at = placed.find((one) => one.car.id === obstacle.owner)?.pose ?? obstacle;
        const [dx, dz] = [at.x - pose.x, at.z - pose.z];
        const isAhead = dx * Math.sin(pose.heading) + dz * Math.cos(pose.heading) >= -half;
        return isMine && isAhead && distance <= until + spareOf(car, way, false) + obstacle.radius;
      }
      const beside = Math.abs(offset + width) <= room;
      const speed = closing(obstacle, heading);
      const far = speed < STANDING ? end : Math.max(half + PASS_FREE_AHEAD, back + speed * time);
      return beside && distance + obstacle.radius >= -half && distance - obstacle.radius <= far;
    });
  });
  return stays ? "stays" : comes ? "comes" : undefined;
}

/**
 * REQ-028: the places of the car on such a way, at `most` m/s: over to the side before the thing, along
 * it, and back. It moves sideways as fast as `steer` moves it, and turns as `carPose` turns it, so its
 * outline here is the one that it has later. It is `lead` metres before the thing.
 */
function wayPoses(
  car: TrafficCar,
  path: readonly Stretch[],
  { width, until }: Pick<Pass, "width" | "until">,
  lead: number,
  most: number,
): Pose[] {
  const poses: Pose[] = [];
  const front = Math.max(0, lead - SWEEP_LEAD);
  let [at, shift, speed] = [0, car.shift, Math.min(car.speed, most)];
  while (at < until || shift !== 0) {
    speed = Math.min(most, speed + IDM.maxAcceleration * SWEEP_SECONDS);
    const left = (at < until ? width : 0) - shift;
    // While it drives straight on, longer steps show the same.
    const seconds = Math.min(left === 0 ? Infinity : SWEEP_SECONDS, SWEEP_WAY / speed);
    const move = Math.min(Math.abs(left), SHIFT_SPEED * seconds) * Math.sign(left);
    // It does not pass the front of the thing before it is beside it.
    const isOver = at >= front || Math.abs(left) <= Math.abs(move);
    const next = at + speed * seconds;
    // It comes to the very place where it turns back.
    at = !isOver ? Math.min(front, next) : at < until ? Math.min(until, next) : next;
    shift = Math.abs(left) <= Math.abs(move) ? shift + left : shift + move;
    const pose = placeAhead(path, at, shift);
    const turn = move === 0 ? 0 : turnOf(car, SHIFT_SPEED * Math.sign(move), speed);
    poses.push({ ...pose, heading: pose.heading + turn });
    // Beside the thing and back on its lane it drives straight again.
    if (turn !== 0 && Math.abs(left) <= Math.abs(move)) poses.push(pose);
  }
  return poses;
}

/**
 * The outlines on a way when the car creeps, so that it moves sideways nearly on the spot, and when nothing
 * holds it up. What it really does is in between: somebody may stop it anywhere.
 */
const waysOver = (car: TrafficCar, path: readonly Stretch[], way: Pass, lead: number) =>
  [SWEEP_CREEP, way.slow ? WIDE_SPEED : Infinity].map((most) =>
    wayPoses(car, path, way, lead, Math.min(most, laneAheadSpeed(path))),
  );

const laneAheadSpeed = (path: readonly Stretch[]) =>
  Math.min(...path.map(({ lane }) => lane.speed));

/** How many of these outlines run into no wall, tree or parked car, up to the first one that does. */
function wallsFree(
  car: TrafficCar,
  pose: Pose,
  ways: readonly (readonly Pose[])[],
  { input: { wall }, looking }: Pick<Scene, "input" | "looking">,
): number {
  if (!wall) return ways.length;
  const shut = ways.findIndex((poses) => {
    let from = pose;
    return poses.some((to) => {
      looking.tests -= 1;
      const isHit = hitsWall(car, from, to, wall);
      from = to;
      return isHit;
    });
  });
  return shut < 0 ? ways.length : shut;
}

/** True when a wall, a tree or a parked car stands in the way of the whole outline of the car. */
function hitsWall(
  car: TrafficCar,
  from: Pose,
  to: Pose,
  wall: NonNullable<TrafficInput["wall"]>,
  room = 0,
): boolean {
  // The short way round, also over north and on a turning place.
  const turn = to.heading - from.heading;
  const heading = from.heading + Math.atan2(Math.sin(turn), Math.cos(turn));
  const { halfLength: long, halfWidth: wide, ...at } = boxAt(car, to);
  const box = { ...at, heading, halfLength: long + room, halfWidth: wide + room };
  return wall(from, box) !== undefined;
}

/**
 * REQ-028: true when the car touches no wreck and nobody who stands on such a way. The band beside the
 * lane does not tell that: the way leads across the other lane, and it may begin beside the thing. On one
 * of its outlines is enough for things, as `steer` keeps it clear of them. Cars that wait must be clear of
 * all: with one of them it would stand nose to nose for good.
 */
function sweepFree(
  car: TrafficCar,
  start: Pose,
  ways: readonly (readonly Pose[])[],
  boxes: readonly Beside[],
  all: boolean,
): boolean {
  const from = boxAt(car, start);
  // A car that queues behind it does not matter. To whom it is closer already it must not come closer.
  const { x, z, heading } = start;
  const ahead = (box: Box) => (box.x - x) * Math.sin(heading) + (box.z - z) * Math.cos(heading);
  const near = boxes
    .filter(({ box }) => !all || ahead(box) > -from.halfLength)
    .map(({ box, room }) => ({
      box,
      room: isWithin(from, box, room) ? boxGap(from, box) - NEARER : room,
    }));
  const isFree = (poses: readonly Pose[]) =>
    poses.every((pose) => {
      const here = boxAt(car, pose);
      return !near.some(({ box, room }) => isWithin(here, box, room));
    });
  return all ? ways.every(isFree) : ways.some(isFree);
}

/** The desired speed: the lane's limit, lowered early enough for slower lanes ahead. */
function desiredSpeed(path: readonly Stretch[]) {
  let desired = Infinity;
  for (const { lane, start } of path) {
    desired = Math.min(desired, Math.sqrt(lane.speed ** 2 + 2 * ANTICIPATION * Math.max(0, start)));
  }
  return desired;
}

/** How fast (m/s) a car drives at most on its way round something: slowest while it moves sideways. */
function paceOf({ pass, s, shift }: TrafficCar) {
  const most = pass?.slow ? WIDE_SPEED : Infinity;
  if (!pass?.creeps) return most;
  const left = shift === pass.width ? Math.max(0, pass.until - s) : 0;
  return Math.min(most, Math.sqrt(SWEEP_CREEP ** 2 + 2 * ANTICIPATION * left));
}

interface Placed {
  readonly car: TrafficCar;
  readonly pose: Pose;
}

/**
 * Obstacles for the other cars: each passing car, and the end of the stretch of the
 * opposite lane it needs, so that oncoming cars stop before it. One that asks for its way has no more
 * than that end.
 */
function passObstacles(graph: RoadGraph, placed: readonly Placed[]): Obstacle[] {
  const obstacles: Obstacle[] = [];
  for (const one of placed) {
    const { car, pose } = one;
    const { asksWay, turn } = car;
    // One that has broken down on a junction is also in the way of those on other links.
    // The same counts for one that was hit beside its lane. It goes nowhere, so it needs no way.
    if (hasBrokenDown(one)) {
      if (car.shift !== 0 || turn || laneAt(graph, car.lane).junction) obstacles.push(asThing(one));
      continue;
    }
    const pass = car.pass ?? asksWay;
    if (!pass && !turn && car.shift === 0) continue;
    if (!asksWay) obstacles.push(bodyOf(car, pose));
    // REQ-028: nobody drives into the rest of its arc, or into the place where it arrives.
    if (turn) obstacles.push(...arcOf(car, turn));
    if (pass) obstacles.push(...endsOf(graph, car, pass, asksWay ? "asks" : "has"));
  }
  return obstacles;
}

/** The rest of the arc of a car that turns round, and the place where it arrives. */
function arcOf({ id }: TrafficCar, turn: Turn): Obstacle[] {
  const places: Obstacle[] = [];
  const end = turnLength(turn);
  for (let done = turn.done; done < end + ARC_STEP; done += ARC_STEP) {
    const { x, z } = turnPose(turn, Math.min(done, end));
    places.push({ x, z, radius: 2, owner: id, keeps: "has" });
  }
  return places;
}

/** How far (m) behind the end of its way a car keeps the other lane free, and half its own length. */
const spareOf = (car: TrafficCar, { width, slow }: Pass, asks: boolean) =>
  halfLength(car) + Math.max(RESERVE_AHEAD, asks || slow ? DODGE_RETURN * Math.abs(width) : 0);

/** The end of the stretch of the opposite lane that a car needs for its way. */
function endsOf(
  graph: RoadGraph,
  car: TrafficCar,
  pass: Pass,
  keeps: NonNullable<Obstacle["keeps"]>,
): Obstacle[] {
  const { width, until, onward, slow } = pass;
  // On the right side of the lane nobody comes towards it, but on the ground beside it somebody may.
  if (width < 0 && !slow) return [];
  const path = stretches(graph, car);
  // The end stays where it is until the car is back on its lane.
  const ahead = Math.max(0, until + spareOf(car, pass, keeps === "asks") - car.s);
  // A way that leads beyond the other lane needs that one, too.
  const opposite = oppositeWidth(graph, car.lane, car.s) ?? Infinity;
  // On a slow way others come round the thing from the other side: they leave it the place where it returns.
  const shifts = [width, ...(opposite < width ? [opposite] : []), ...(slow ? [0] : [])];
  return shifts.map((shift) => {
    const { x, z, heading } = placeAhead(onward ? path : path.slice(0, 1), ahead, shift);
    return { x, z, radius: 1, owner: car.id, keeps, bound: heading };
  });
}

/** What limits a car's speed this step. */
interface Limit {
  readonly gap: number;
  readonly leader?: TrafficCar | undefined;
  readonly obstacle?: Obstacle | undefined;
  /** With an obstacle: the bumper gap to the red light ahead; Infinity without one. */
  readonly red?: number;
  /** At a stop line: the car that keeps this one there. */
  readonly by?: TrafficCar | undefined;
}

/** All that a car knows of its surroundings in this step. */
interface Scene {
  readonly graph: RoadGraph;
  readonly path: readonly Stretch[];
  readonly placed: readonly Placed[];
  readonly obstacles: Obstacle[];
  readonly input: TrafficInput;
  readonly looking: Looking;
}

/** REQ-073: who looks for a way or a place to turn round in this step. All cars share it. */
interface Looking {
  /** One car a step is enough. */
  isTaken: boolean;
  /** Who was passed over longest goes first, or the first cars in the list would take every step. */
  readonly next: TrafficCar | undefined;
  /** So many more questions to the walls may begin a new way. */
  tests: number;
  /** It has not asked about all its ways yet. */
  isCut: boolean;
}

/** The car goes round the thing, somebody keeps it from doing so, or there is no way round. */
type Outcome = "goes" | "waits" | "shut";

const hasBrokenDown = ({ car }: Placed) => car.stalled > 0;
/** A car that has broken down stands on the lane of another one when it heads less than 60 degrees aside. */
const SAME_WAY = 0.5;
/** A car whose driver is out or that has just been hit: one goes round it as round a wreck. */
const asThing = ({ car, pose }: Placed): Obstacle => ({ ...bodyOf(car, pose), wreck: true });

/** The rectangle of a thing or a person; one without a box, such as the driver beside a wreck, is a square. */
function solidBox({ x, z, radius, box }: Obstacle): Box {
  return { x, z, ...(box ?? { heading: 0, halfLength: radius, halfWidth: radius }) };
}

/**
 * The ways round a thing, the best one first: over the road, and then, where the ground is known, close
 * to the thing or over the ground beside the road (REQ-028).
 */
function waysRound(
  { graph, path, placed, obstacles, input }: Scene,
  car: TrafficCar,
  pose: Pose,
  blocking: Obstacle,
  lead: number,
  wide: boolean,
): Pass[] {
  const broken = placed.filter((one) => hasBrokenDown(one) && one.car.id !== blocking.owner);
  const lying = obstacles.filter((one) => one !== blocking && canGoRound(one));
  const thingsOf = (some: readonly Placed[]) => [blocking, ...lying, ...some.map(asThing)];
  // One that stands on the other lane may leave room enough on the road.
  const onLane = broken.filter((one) => Math.cos(one.pose.heading - pose.heading) > SAME_WAY);
  const half = halfLength(car);
  const least = lead + half + 2 * blocking.radius;
  const opposite = oppositeWidth(graph, car.lane, car.s);
  const waysOf = (
    left: number,
    right: number,
    things: readonly Obstacle[],
    how: Pick<Pass, "slow"> = {},
  ) => {
    const band = bandOf(car, how);
    const gap = how.slow ? SLOW_GAP : PASS_GAP;
    return [
      wayRound(path, blocking, things, { side: 1, most: left, half, band, gap, least }),
      wayRound(path, blocking, things, { side: -1, most: right, half, band, gap, least }),
    ]
      .flatMap((way) => (way ? [{ ...way, ...how, onward: true as const }] : []))
      .sort((a, b) => Math.abs(a.width) - Math.abs(b.width));
  };
  const left = opposite === undefined ? DODGE_ROOM : Math.max(DODGE_LEFT, opposite + DODGE_ROOM);
  const ways: Pass[] = waysOf(left, DODGE_ROOM, thingsOf(onLane));
  if (!wide || !input.wall) return ways;
  const slow = waysOf(WIDE_ROOM, WIDE_ROOM, thingsOf(broken), { slow: true });
  // On a bend a car needs a little more room than the lanes tell.
  const wider = MORE_WAY.flatMap((on) =>
    MORE_ROOM.flatMap((more) =>
      slow.map(({ width, until, ...way }) => ({
        ...way,
        width: width + (width < 0 ? -more : more),
        until: until + on,
      })),
    ),
  );
  return [...ways, ...wider.filter(({ width }) => Math.abs(width) <= WIDE_ROOM)];
}

/** What this car remembers of the ways from here: nothing at a new place, and nothing older than 5 s. */
function wallsAt(car: TrafficCar): Walls {
  const { lane, s, shift, walls } = car;
  const isThere =
    walls?.lane === lane &&
    Math.abs(walls.s - s) < SAME_PLACE &&
    walls.place.endsWith(` ${shift.toFixed(1)}`);
  if (isThere && walls.looks > 0) return walls;
  const place = `${lane} ${s.toFixed(1)} ${shift.toFixed(1)}`;
  car.walls = { place, lane, s, ways: new Map(), tried: new Set(), looks: WALL_LOOKS };
  return car.walls;
}

/** A box that a way must keep clear of, with so much room (m). */
interface Beside {
  readonly box: Box;
  readonly room: number;
}

/**
 * A car that stands beside the way. On a road so narrow that two cars do not have their width on their own
 * lanes, it may come as near as it does there, but not nearer.
 */
function standsBeside(
  car: TrafficCar,
  path: readonly Stretch[],
  { car: other, pose }: Placed,
): Beside {
  const box = boxAt(other, pose);
  const body = bodyOf(other, pose);
  const isOnLane = other.shift === 0 && !other.turn;
  const least = (isOnLane ? onWay(path, body, 0) : [])
    .filter(({ heading }) => Math.cos(pose.heading - heading) < 0)
    .map(({ offset, heading }) => Math.abs(offset) - roomBeside(car, body, heading) - TOUCH_ROOM);
  return { box, room: Math.min(SWEEP_ROOM, ...least) };
}

/**
 * REQ-059: starts to go round a standing thing on the first way that is free, also near the end of a
 * lane and on a junction. Where the car would come back to its lane only behind a stop line, it must be
 * its turn there, and it claims the junction.
 */
function goRound(
  scene: Scene,
  car: TrafficCar,
  blocking: Obstacle,
  gap: number,
  wide: boolean,
): Outcome {
  const { graph, path, placed, obstacles, looking } = scene;
  const others = obstacles.filter((one) => !canGoRound(one));
  const pose = carPose(graph, car);
  // Those who wait beside it drive on some time; what lies there does not.
  const waiting: Beside[] = [];
  const lying: Beside[] = [];
  for (const one of placed)
    if (one.car !== car && one.car.speed < STANDING)
      (hasBrokenDown(one) ? lying : waiting).push(standsBeside(car, path, one));
  for (const one of obstacles)
    if (canGoRound(one)) lying.push({ box: solidBox(one), room: SWEEP_ROOM });
    else if (isPerson(one) && Math.hypot(one.x - pose.x, one.z - pose.z) < PEOPLE_NEAR)
      waiting.push({ box: solidBox(one), room: SWEEP_ROOM });
  let outcome: Outcome = "shut";
  const openOf = (ways: readonly (readonly Pose[])[]) => wallsFree(car, pose, ways, scene);
  const walls = wallsAt(car);
  // It has got nowhere on this way: it takes the next one, or it would stand there for good.
  if (car.pass?.from === walls.place) walls.tried.add(car.pass.name as string);
  car.asksWay = undefined;
  for (const way of waysRound(scene, car, pose, blocking, gap, wide)) {
    const key = `${way.width.toFixed(1)} ${way.until.toFixed(1)}`;
    if (walls.tried.has(key)) {
      outcome = "waits";
      continue;
    }
    const known = walls.ways.get(key);
    if (known === 0) continue;
    const both = waysOver(car, path, way, gap);
    // This costs less than the walls do.
    if (!sweepFree(car, pose, both, lying, false)) continue;
    if (known === undefined && looking.tests <= 0) {
      // It does not know yet whether the street is closed.
      looking.isCut = true;
      outcome = "waits";
      break;
    }
    const open = known ?? openOf(both);
    walls.ways.set(key, open);
    const ways = both.slice(0, open);
    if (!sweepFree(car, pose, ways, lying, false)) continue;
    // At more than a creep it would run into a wall, or into the next thing behind this one.
    const isFast = open === both.length && sweepFree(car, pose, both.slice(1), lying, false);
    const creeps = !isFast && { creeps: true as const };
    const place = { from: walls.place, name: key };
    const pass = { ...way, ...creeps, ...place, until: car.s + way.until };
    const isFree = sweepFree(car, pose, ways, waiting, true);
    const busy = whoIsThere(car, pose, path, way, placed, others) ?? (isFree ? undefined : "comes");
    outcome = "waits";
    if (busy === "comes" && (way.width > 0 || way.slow) && car.blocked > ASK_WAY)
      car.asksWay ??= pass;
    if (busy) continue;
    const claim = claimOf(scene, car, way.until);
    if (!claim) continue;
    // A gate may have closed since, so the car looks once more before it goes.
    if (known !== undefined) walls.ways.set(key, openOf(ways));
    if ((walls.ways.get(key) as number) < open) continue;
    claim();
    car.pass = pass;
    car.held = 0;
    car.asksWay = undefined;
    // The next car that looks in this step sees it already.
    obstacles.push(...endsOf(graph, car, pass, "has"));
    return "goes";
  }
  // There is no other one: it goes back to its lane, where it holds nobody.
  if (car.pass?.from === walls.place) car.pass = undefined;
  return outcome;
}

/**
 * How the car claims the junction that it crosses before it comes back to its lane so far ahead, and with it
 * those that short links lead to. A junction behind a street where it can stand has its own turn. Undefined
 * before its turn.
 */
function claimOf({ graph, path, placed, input }: Scene, car: TrafficCar, until: number) {
  const { trafficLightState } = input;
  const nothing = () => undefined;
  const first = path.find(({ lane }) => !lane.junction && lane.next.length > 0);
  if (!first) return nothing;
  const { index, lane, start } = first;
  const line = start + lane.length;
  if (until <= line - halfLength(car) - STOP_GAP || holds(graph, car, lane.node)) return nothing;
  // The way leads round who has broken down.
  const cars = placed.filter((one) => !hasBrokenDown(one)).map((one) => one.car);
  if (mustStop(graph, cars, car, index, line, trafficLightState)) return undefined;
  return () => {
    car.byLight ||= lightFor(graph, car, index, trafficLightState) !== "off";
    car.reserved = lane.node;
  };
}

/** True for one that stands before a thing for long: it is too big for any way, so others go round it, too. */
const findsNoWay = ({ blocked, pass, asksWay }: TrafficCar) =>
  blocked > NO_GAP && !pass && !asksWay;

/** The standing thing that limits the car: a wreck, a car that has broken down, the player's parked one. */
function thingAhead(limit: Limit, placed: readonly Placed[]) {
  const { leader, by, obstacle, gap, red } = limit;
  // One on the junction behind the stop line counts, too.
  const next = leader ?? by;
  if (next) {
    const found = placed.find((one) => one.car === next) as Placed;
    return hasBrokenDown(found) || findsNoWay(next) ? asThing(found) : undefined;
  }
  if (!obstacle || !canGoRound(obstacle)) return undefined;
  // A player at a red light waits as everybody does; nobody goes round them.
  const waits = (red as number) - gap - 2 * obstacle.radius <= LIGHT_REACH;
  return obstacle.wreck || !waits ? obstacle : undefined;
}

/**
 * REQ-028: before a thing the car goes round it. The first one stands a moment before it does, as the
 * thing may drive on; those who know of it look at once. Where nobody gets through, the street is closed.
 */
function getPast(scene: Scene, car: TrafficCar, limit: Limit, thing: Obstacle) {
  const { blockages } = scene.input;
  if (car.blocked > BLOCKED_PASS_SECONDS) blockages?.know(thing);
  const known = blockages?.isKnown(thing) === true;
  const wide = known || car.blocked > WIDE_AFTER;
  const at = meets(scene.path, car, thing);
  const outcome = goRound(scene, car, thing, at?.gap ?? (car.against ? 0 : limit.gap), wide);
  const isShut = outcome === "shut" ? wide : outcome === "waits" && car.blocked > NO_GAP;
  // What a bus cannot pass, a car may. But nobody gets past a bus that has stood there for long.
  const holdsAll = !car.trail || car.blocked > NO_GAP;
  if (isShut && holdsAll && at) blockages?.close(thing, at.index, at.hit.s);
}

/** True when it is time to look for a way round the thing: it has stood there, or knows of it. */
const looksPast = (
  car: TrafficCar,
  { gap }: Limit,
  thing: Obstacle,
  known: Blockages | undefined,
) => car.blocked > BLOCKED_PASS_SECONDS || (gap <= PLAN_REACH && known?.isKnown(thing) === true);

/** How far (m) the car still gets on its lane; Infinity while nothing closes it. */
const roadLeft = (car: TrafficCar, { blockages }: TrafficInput) =>
  blockages?.any ? blockages.roadLeft(car.lane, car.s) : Infinity;

/** True when the car touches nobody and nothing between two places (m) of its turn. */
function turnFree(
  car: TrafficCar,
  turn: Turn,
  from: number,
  to: number,
  { placed, obstacles }: Pick<Scene, "placed" | "obstacles">,
) {
  const reach = turn.back + 2 * turn.radius + 2 * halfLength(car);
  const isNear = ({ x, z }: Pick<Pose, "x" | "z">, more: number) =>
    Math.hypot(x - turn.from.x, z - turn.from.z) < reach + more;
  const boxes = placed.flatMap((one) =>
    one.car !== car && isNear(one.pose, halfLength(one.car)) ? [boxAt(one.car, one.pose)] : [],
  );
  const round: Obstacle[] = [];
  for (const one of obstacles) {
    if (one.owner !== undefined || !isNear(one, one.radius)) continue;
    if (one.box) boxes.push({ x: one.x, z: one.z, ...one.box });
    else round.push(one);
  }
  for (let done = from; ; done = Math.min(to, done + TURN_STEP)) {
    const here = boxAt(car, turnPose(turn, done));
    if (boxes.some((box) => boxGap(here, box) < TURN_ROOM)) return false;
    if (round.some(({ x, z, radius }) => circleOutOfBox(x, z, radius + TURN_ROOM, here)))
      return false;
    if (done >= to) return true;
  }
}

/** True when somebody drives up to the turning car who could not stop before it. */
function somebodyComes(car: TrafficCar, pose: Pose, turn: Turn, { placed, obstacles }: Scene) {
  const near = turn.back + 2 * turn.radius + 2 * halfLength(car);
  const comes = placed.some(({ car: other, pose: at }) => {
    if (other === car) return false;
    const between = halfLength(other) + halfLength(car);
    // Two that turn at the same time would meet, and so would one that goes round a thing there.
    const left = other.pass ? Math.max(0, other.pass.until - other.s) : 0;
    if (other.turn ?? other.pass)
      return Math.hypot(pose.x - at.x, pose.z - at.z) - between < near + left;
    if (other.speed < STANDING) return false;
    const stops = other.speed ** 2 / (2 * YIELD_BRAKING) + TURN_CLEAR;
    // One that has just gone past it is before the place where its arc begins.
    return [pose, turn.from].some(({ x, z }) => {
      const [dx, dz] = [x - at.x, z - at.z];
      const isAhead = dx * Math.sin(at.heading) + dz * Math.cos(at.heading) >= 0;
      return isAhead && Math.hypot(dx, dz) - between < stops;
    });
  });
  const time = turnLength(turn) / TURN_SPEED;
  return (
    comes ||
    obstacles.some(({ speed = 0, ...one }) => {
      const pace = Math.abs(speed);
      return pace >= STANDING && comesNear(pose, { ...one, speed }, near + pace * time);
    })
  );
}

/** REQ-028: starts to turn round where the street ahead is closed and the other lane is free. */
function turnRound(scene: Scene, car: TrafficCar, pose: Pose) {
  const { graph, input, looking } = scene;
  const { wall } = input;
  const beside = oppositeOf(graph, car.lane, car.s);
  if (car.trail || !beside || beside.width < TURN_WIDTH) return;
  const { lane } = beside;
  const other = laneAt(graph, lane);
  const turns = TURN_BACKS.flatMap((back): Turn[] => {
    const { heading } = pose;
    const from = {
      ...{ x: pose.x - back * Math.sin(heading), z: pose.z - back * Math.cos(heading), heading },
    };
    const { s } = nearestOnLane(other, from.x, from.z);
    const isOpen = input.blockages?.roadLeft(lane, s) === Infinity;
    if (other.length - s < TURN_ONWARDS || !isOpen) return [];
    const to = lanePose(other, s);
    return TURN_RADII.map((radius) => ({ lane, s, back, from, to, radius, done: 0 }));
  });
  const { ways } = wallsAt(car);
  const isFree = (turn: Turn) => {
    const end = turnLength(turn);
    const name = `turn ${turn.back} ${turn.radius}`;
    if (ways.has(name) || !turnFree(car, turn, 0, end, scene)) return false;
    if (somebodyComes(car, pose, turn, scene)) return false;
    if (!wall) return true;
    if (looking.tests <= 0) {
      looking.isCut = true;
      return false;
    }
    for (let done = 0; done < end; done += TURN_STEP) {
      looking.tests -= 1;
      if (!hitsWall(car, turnPose(turn, done), turnPose(turn, done + TURN_STEP), wall, TURN_ROOM))
        continue;
      ways.set(name, 0);
      return false;
    }
    return true;
  };
  car.turn = turns.find(isFree);
  if (car.turn) scene.obstacles.push(...arcOf(car, car.turn));
}

/** One step of a car that turns round. It waits for whoever is in its way. */
function stepTurn(scene: Scene, car: TrafficCar, turn: Turn, dt: number) {
  const { graph, input } = scene;
  const end = turnLength(turn);
  const free = turnFree(car, turn, turn.done, Math.min(end, turn.done + TURN_LOOK), scene);
  car.state = "turn";
  car.speed = free ? TURN_SPEED : 0;
  car.jammed = free ? 0 : (car.jammed ?? 0) + dt;
  turn.done += car.speed * dt;
  if (turn.done < end) return;
  car.turn = undefined;
  car.came = undefined;
  car.lane = turn.lane;
  car.s = turn.s;
  car.route = [];
  car.waited = 0;
  // It may have begun beside its lane.
  Object.assign(car, { shift: 0, drift: 0, lean: 0, held: 0, against: undefined });
  endClaim(car);
  extendRoute(graph, car, input.pick, undefined, input.blockages);
}

/** REQ-028: another way at the last junction before a closed street, unless the car is about to cross it. */
function reroute(graph: RoadGraph, car: TrafficCar, { pick, longWays, blockages }: TrafficInput) {
  if (!blockages?.any) return;
  const lanes = [car.lane, ...car.route];
  const at = lanes.findIndex(
    (index, k) => k > 0 && blockages.isShut(index) && !blockages.isShut(lanes[k - 1] as number),
  );
  if (at < 0) return;
  const last = laneAt(graph, lanes[at - 1] as number);
  const long = longWays?.get(car.variant);
  const waits = car.speed < STANDING;
  if (last.junction || (holds(graph, car, last.node) && !waits)) return;
  if (blockages.isShut(waysOn(graph, car, last, long, blockages)[0] as number)) return;
  if (car.reserved === last.node) endClaim(car);
  car.route.length = at - 1;
  extendRoute(graph, car, pick, long, blockages);
}

/**
 * The car that has waited for the most steps until it may look for a way (see `Looking`). Only one that
 * decides in this step: one far away that is not on its beat would hold up all others.
 */
function passedOverMost(cars: readonly TrafficCar[], beats: readonly number[]) {
  let most: TrafficCar | undefined;
  for (const [i, car] of cars.entries())
    // Who turns round or stands with a driver outside does not look now.
    if (
      car.passedOver &&
      beats[i] !== 0 &&
      !car.turn &&
      car.stalled === 0 &&
      car.passedOver > (most?.passedOver ?? 0)
    )
      most = car;
  return most;
}

/** The REQ-028 reactions after the driving step: pass, turn round, and the state shown. */
function react(scene: Scene, car: TrafficCar, pose: Pose, limit: Limit, dt: number) {
  const { leader: next, obstacle, gap, by } = limit;
  const near = gap <= BLOCK_REACH || car.against !== undefined;
  const standing = car.speed < STANDING && near;
  const thing = car.against ?? thingAhead(limit, scene.placed);
  // Who walks by in between does not start the time again.
  const holds = standing && obstacle && isPerson(obstacle);
  car.blocked = standing && thing ? car.blocked + dt : holds ? car.blocked : 0;
  // It waits for one that goes round the thing, or for the way that this one needs.
  const yields = standing && obstacle?.owner !== undefined;
  const queues = (standing && (next?.jammed ?? 0) > 0) || (by?.jammed ?? 0) > 0;
  const inJam = car.speed < STANDING && (car.blocked > 0 || yields || queues);
  car.jammed = inJam ? (car.jammed ?? 0) + dt : 0;
  // It keeps its turn until it is really on its way.
  if (inJam) car.yields = (car.yields ?? 0) + dt;
  else if (car.speed > FOLLOWED) car.yields = 0;
  if (!thing) car.asksWay = undefined;
  car.looks = Math.max(0, (car.looks ?? 0) - dt);
  // One that stands beside a thing and gets no farther looks for another way.
  const stuck = car.blocked > BLOCKED_PASS_SECONDS;
  const { looking } = scene;
  // It slows down first, or it would lose its speed in one step.
  const isSlow = car.speed <= TURN_APPROACH + STANDING;
  const isBefore = () => !car.pass && isSlow && roadLeft(car, scene.input) < TURN_REACH;
  const seen = thing && looksPast(car, limit, thing, scene.input.blockages) ? thing : undefined;
  const wants = car.looks === 0 && (!car.pass || stuck) && (seen !== undefined || isBefore());
  const isItsTurn = !looking.isTaken && (looking.next ?? car) === car;
  car.passedOver = wants && !isItsTurn ? (car.passedOver ?? 0) + 1 : 0;
  if (wants && isItsTurn) {
    const before = car.pass;
    if (seen) getPast(scene, car, limit, seen);
    if (isBefore()) turnRound(scene, car, pose);
    looking.isTaken = true;
    // One that rolls is somewhere else in the next step, and would ask everything again.
    const goesOn = looking.isCut && car.speed < STANDING;
    car.looks = goesOn ? 0 : car.pass === before ? 1 / LOOKS : GET_GOING;
    if (car.walls && !looking.isCut) car.walls.looks -= 1;
  }
  if (car.turn) car.state = "turn";
  else if (car.pass) car.state = "pass";
  else if (car.honking > 0) car.state = "honk";
  else if (standing) car.state = "wait";
  else if (next && gap <= FOLLOW_REACH) car.state = "follow";
  else car.state = "drive";
}

/**
 * REQ-091: a car that has stood for people long enough asks for its turn, until it drives or waits
 * for something else.
 */
function askForTurn(car: TrafficCar, { gap, obstacle }: Limit, dt: number) {
  const { yielded = 0 } = car;
  if (obstacle && isPerson(obstacle)) car.yielded = car.speed < STANDING ? yielded + dt : yielded;
  else if (car.speed > MOVES || gap < BLOCK_REACH) car.yielded = 0;
  // Who stands at the kerb and is in the way must go first, so the car does not hold them.
  car.asks = yielded > ASK_SECONDS && obstacle?.crosses !== false;
}

/** REQ-028: to whom or what the car would come closer than `room` with this change, and nearer than now. */
function touched(
  { graph, placed, obstacles }: Pick<Scene, "graph" | "placed" | "obstacles">,
  car: TrafficCar,
  pose: Pose,
  change: Partial<TrafficCar>,
  room: number,
): Obstacle | undefined {
  const now = boxAt(car, pose);
  const then = boxAt(car, carPose(graph, { ...car, ...change }));
  const isNearer = (box: Box) =>
    isWithin(then, box, room) && boxGap(then, box) < boxGap(now, box) - NEARER;
  // Some lanes are closer than two cars are wide. There it may come as near as it does on its own lane.
  const isUsual = (other: TrafficCar, box: Box) => {
    if (
      Math.abs(car.shift) > TOUCH_ROOM ||
      other.shift !== 0 ||
      other.turn ||
      [car.lane, ...car.route].includes(other.lane)
    )
      return false;
    const onLane = boxAt(car, carPose(graph, { ...car, ...change, shift: 0, drift: 0 }));
    return boxGap(then, box) > boxGap(onLane, box) - TOUCH_ROOM;
  };
  const beside = placed.find(({ car: other, pose: { x, z } }) => {
    const far = halfLength(car) + halfLength(other) + FAR_APART;
    if (other === car || (x - pose.x) ** 2 + (z - pose.z) ** 2 > far * far) return false;
    // Where it is now: in this step it may have come nearer already.
    const box = boxAt(other, carPose(graph, other));
    return isNearer(box) && !isUsual(other, box);
  });
  return beside
    ? asThing(beside)
    : obstacles.find((one) => canGoRound(one) && one.owner !== car.id && isNearer(solidBox(one)));
}

const isBesideLane = ({ car }: Placed) => car.shift !== 0 || car.turn !== undefined;

/**
 * Moves the car sideways towards the opposite lane while it passes, and back after. Returns how far (m)
 * it drives on: not into somebody who stands on its way beside the lane (REQ-028).
 */
function steer(
  scene: Pick<Scene, "graph" | "placed" | "obstacles" | "input">,
  car: TrafficCar,
  pose: Pose,
  travel: number,
  dt: number,
): number {
  const { graph, input } = scene;
  const pass = car.pass;
  const target = pass && car.s < pass.until ? pass.width : 0;
  const step = SHIFT_SPEED * dt;
  const wish =
    target > car.shift ? Math.min(target, car.shift + step) : Math.max(target, car.shift - step);
  const drift = dt > 0 ? (wish - car.shift) / dt : 0;
  const s = car.s + travel;
  if (!pass && car.shift === 0 && !car.lean) {
    // One that stands beside its lane, on its way round a thing, may reach over the way of this one.
    if (travel === 0 || !scene.placed.some(isBesideLane)) return travel;
    const meets = { ...scene, placed: scene.placed.filter(isBesideLane), obstacles: [] };
    if (!touched(meets, car, pose, { s }, -SCRAPE)) return travel;
    car.speed = 0;
    return 0;
  }
  const leaning = (change: Partial<TrafficCar>) => ({
    ...change,
    lean: leanTo(graph, car, pose, { ...change, s }),
  });
  const aside = leaning({ shift: wish, drift });
  const isStraight = drift === 0 && !car.lean && aside.lean === 0;
  const isAsideFree = isStraight || !touched(scene, car, pose, aside, TOUCH_ROOM);
  // What it does between a creep and full speed the walls do not know yet.
  const { wall } = input;
  const mindsWalls =
    wall && drift !== 0 && travel > 0 && !pass?.scrapes && !hitsWall(car, pose, pose, wall);
  const isOpen = (change: Partial<TrafficCar>) =>
    !mindsWalls || !hitsWall(car, pose, carPose(graph, { ...car, ...change, s }), wall);
  // It goes on to the side, or straight on, or as it is while there is no room to turn straight.
  const on = [...(isAsideFree ? [aside] : []), leaning({ shift: car.shift, drift: 0 }), {}].find(
    (change) => !touched(scene, car, pose, { ...change, s }, -SCRAPE) && isOpen(change),
  );
  const goesOn = on !== undefined;
  Object.assign(car, on ?? (isAsideFree && isOpen(aside) ? aside : {}));
  car.held = goesOn || travel === 0 ? 0 : (car.held ?? 0) + dt;
  if (!goesOn) car.speed = 0;
  // It would stand there for good: it looks for another way round whoever holds it.
  car.against = car.held > GIVE_UP ? touched(scene, car, pose, { s }, -SCRAPE) : undefined;
  if (pass && car.held > GIVE_UP && !car.against) pass.scrapes = true;
  // A way straight on ends where it leads to, not where it begins.
  if (pass && car.s >= pass.until && car.shift === 0 && car.drift === 0 && !car.lean)
    car.pass = undefined;
  return goesOn ? travel : 0;
}

/** REQ-028: how far (rad) the car is turned out of its lane after this change: it turns little by little. */
function leanTo(graph: RoadGraph, car: TrafficCar, pose: Pose, change: Partial<TrafficCar>) {
  const lane = carPose(graph, { ...car, ...change, lean: 0 }).heading;
  const wish = turnOf(car, change.drift as number, car.speed);
  const turn = lane + wish - pose.heading;
  const short = Math.atan2(Math.sin(turn), Math.cos(turn));
  if (Math.abs(short) <= MOST_LEAN) return wish;
  const lean = pose.heading + MOST_LEAN * Math.sign(short) - lane;
  return Math.atan2(Math.sin(lean), Math.cos(lean));
}

/** REQ-078: what a driver sees on the way ahead; distances (m) count from the front bumper. */
export interface ViewAhead {
  /** The thing asked for, when it is in the way: how far right of the lane centre it is, and the lane there. */
  readonly thing?:
    | {
        readonly gap: number;
        readonly offset: number;
        readonly heading: number;
        /**
         * Metres from the lane centre there to the middle of the road, or to the edge of the lane.
         * The first question at a place looks at all lanes, so ask only when it matters.
         */
        readonly half: () => number;
      }
    | undefined;
  /** The car ahead; it is searched for when somebody asks, as mostly nobody does. */
  readonly leader?: { readonly car: TrafficCar; readonly gap: number } | undefined;
  /** The next stop line and its light, in the same way. */
  readonly line?: { readonly gap: number; readonly light: LightState } | undefined;
}

/** Where the thing is on the way of the car, and the bumper gap to it; undefined when it is not in the way. */
function meets(path: readonly Stretch[], car: TrafficCar, thing: Obstacle) {
  for (const { index, lane, bounds, start } of path) {
    if (clearOf(bounds, thing, car.shift)) continue;
    const hit = nearestOnLane(lane, thing.x, thing.z);
    if (start + hit.s <= 0 || isBeyond(lane, hit.s, thing)) continue;
    if (!inTheWay(lane, hit, thing, car.shift)) continue;
    return { index, lane, hit, gap: start + hit.s - halfLength(car) - thing.radius };
  }
  return undefined;
}

/** REQ-078: the car ahead, the next light, and where `thing` is on the way of the car. */
export function viewAhead(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  lights: TrafficLightState,
  thing?: Obstacle,
): ViewAhead {
  const path = stretches(graph, car);
  const met = thing && meets(path, car, thing);
  return {
    get leader(): ViewAhead["leader"] {
      const { car: next, gap } = leader(graph, cars, car, path);
      return next && { car: next, gap };
    },
    get line(): ViewAhead["line"] {
      const stop = path.find(({ lane }) => !lane.junction && lane.next.length > 0);
      return (
        stop && {
          gap: stop.start + stop.lane.length - halfLength(car),
          light: lightFor(graph, car, stop.index, lights),
        }
      );
    },
    thing: met && {
      ...{ gap: met.gap, offset: met.hit.offset, heading: lanePose(met.lane, met.hit.s).heading },
      half: () => {
        const width = oppositeWidth(graph, met.index, met.hit.s) ?? Infinity;
        return Math.min(LANE_HALF_WIDTH, width / 2);
      },
    },
  };
}

/**
 * REQ-103: a long vehicle leaves the lanes behind it when its rear does. Out of a junction, its claim
 * ends, unless it cannot stand clear of it here.
 */
function pullRear(graph: RoadGraph, car: TrafficCar, trail: readonly number[]) {
  const crossed = (lanes: readonly number[]) => lanes.some((at) => laneAt(graph, at).junction);
  let behind = car.s - REAR_ROOM;
  let first = trail.length;
  while (first > 0 && behind < halfLength(car)) {
    first -= 1;
    behind += laneAt(graph, trail[first] as number).length;
  }
  const left = trail.slice(first);
  car.trail = left;
  const { junction, length, node } = laneAt(graph, car.lane);
  const isOut = crossed(trail) && !crossed(left) && !junction;
  if (isOut && length >= standLength(car) && node !== car.reserved) endClaim(car);
}

function endClaim(car: TrafficCar) {
  car.reserved = undefined;
  car.byLight = false;
}

/** Moves the car `travel` m along its route. False when it has come to the end of the road. */
function moveOn(
  graph: RoadGraph,
  car: TrafficCar,
  travel: number,
  { pick, longWays, blockages }: Pick<TrafficInput, "pick" | "longWays" | "blockages">,
): boolean {
  car.s += travel;
  let lane = laneAt(graph, car.lane);
  while (car.s > lane.length) {
    const next = car.route.shift();
    if (next === undefined) return false;
    car.s -= lane.length;
    // The pass of a car ends with the lane: the car turns back at once.
    if (car.pass) car.pass.until = car.pass.onward ? car.pass.until - lane.length : -Infinity;
    car.trail?.push(car.lane);
    car.came = car.lane;
    car.lane = next;
    car.waited = 0;
    lane = laneAt(graph, next);
    // Out of the junction: the claim ends, unless the car cannot stand clear of it here.
    const clear = !lane.junction && lane.length >= standLength(car);
    if (clear && !car.trail && lane.node !== car.reserved) endClaim(car);
  }
  if (car.trail) pullRear(graph, car, car.trail);
  extendRoute(graph, car, pick, longWays?.get(car.variant), blockages);
  return true;
}

/** Moves every car by dt seconds and returns the cars still on the road. */
export function stepTraffic(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  dt: number,
  input: TrafficInput,
): TrafficCar[] {
  const placed = cars.map((car) => ({ car, pose: carPose(graph, car) }));
  const passing = passObstacles(graph, placed);
  const obstacles = [...input.obstacles, ...passing];
  grid.fill(obstacles);
  input.blockages?.see(
    () => [
      ...obstacles.filter(canGoRound),
      ...placed.filter((one) => hasBrokenDown(one) || findsNoWay(one.car)).map(({ pose }) => pose),
    ],
    dt,
  );
  const onFoot = input.obstacles.filter(({ player, box }) => player === true && !box);
  const beats = placed.map(({ car, pose }) => input.beat?.(car, pose) ?? 1);
  const next = passedOverMost(cars, beats);
  const looking = { isTaken: false, tests: WALL_TESTS, isCut: false, next };
  const kept: TrafficCar[] = [];
  for (const [index, car] of cars.entries()) {
    car.honking = Math.max(0, car.honking - dt);
    if (car.stalled > 0) {
      car.stalled = Math.max(0, car.stalled - dt);
      car.speed = 0;
      car.state = "wait";
      kept.push(car);
      continue;
    }
    // The car has not moved yet in this step, so its pose is the one placed above.
    const { pose } = placed[index] as Placed;
    if (car.turn) {
      stepTurn({ graph, path: [], placed, obstacles, input, looking }, car, car.turn, dt);
      kept.push(car);
      continue;
    }
    const beat = beats[index] as number;
    if (beat === 0) {
      if (moveOn(graph, car, car.speed * dt, input)) kept.push(car);
      continue;
    }
    /** The time (s) for which the car decides now. */
    const time = beat * dt;
    reroute(graph, car, input);
    const path = stretches(graph, car);
    const ahead = leader(graph, cars, car, path);
    let limit: Limit = ahead.car ? { gap: ahead.gap, leader: ahead.car } : { gap: Infinity };
    let closing = car.speed - ahead.speed;
    const hold = stopLine(graph, cars, car, path, input.trafficLightState, time);
    const stop = hold.end - halfLength(car);
    let waitsFor = ahead.car?.id;
    const blocked = obstacleGap(car, pose, path, obstacles, Math.min(limit.gap, stop));
    if (stop < limit.gap && stop <= blocked.gap) {
      limit = { gap: stop, by: hold.by };
      closing = car.speed;
      waitsFor = hold.by?.id;
    } else if (blocked.gap < limit.gap) {
      limit = { gap: blocked.gap, obstacle: blocked.obstacle, red: hold.by ? Infinity : stop };
      closing = car.speed;
      // One on its way round a thing may wait for this one at its stop line.
      waitsFor = blocked.obstacle?.owner;
    }
    // Who is beside the way behind the place where the car stops does not matter.
    const slow = blocked.beside < limit.gap ? speedBefore(blocked.beside) : Infinity;
    const creeps = paceOf(car);
    const turns = roadLeft(car, input) < TURN_REACH && !car.pass ? TURN_APPROACH : Infinity;
    const desired = Math.min(desiredSpeed(path), slow, creeps, turns);
    // People sit on a blanket: a car stops right before it, as before (REQ-028).
    const steers =
      !car.pass &&
      input.blockages &&
      !limit.obstacle?.stopAtContact &&
      thingAhead(limit, placed) !== undefined;
    const gap = steers ? Math.max(STEER_LEAST, limit.gap - STEER_ROOM) : limit.gap;
    const acceleration = idmAcceleration(car.speed, desired, gap, closing, IDM);
    car.speed = Math.max(0, car.speed + acceleration * time);
    const travel = Math.min(car.speed * dt, blocked.contactGap);
    if (travel === blocked.contactGap) car.speed = 0;
    if (stop < Infinity && car.speed < 0.5) car.waited += time;
    askForTurn(car, limit, time);
    // Before a red light it would wait anyway, but it cannot come at green either.
    const bars = (walker: Obstacle) => (meets(path, car, walker)?.gap ?? Infinity) <= BLOCK_REACH;
    const barred = car.speed < STANDING && onFoot.some(bars);
    car.barred = barred ? (car.barred ?? 0) + time : 0;
    const held = car.speed < STANDING && waitsFor !== undefined;
    car.waitsFor = held ? waitsFor : undefined;
    car.stood = held ? car.stood + time : 0;
    react({ graph, path, placed, obstacles, input, looking }, car, pose, limit, time);
    const way = steer({ graph, placed, obstacles, input }, car, pose, travel, dt);
    if (moveOn(graph, car, way, input)) kept.push(car);
  }
  return kept;
}
