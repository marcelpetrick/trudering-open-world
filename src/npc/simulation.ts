// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Traffic and pedestrians around the players: spawning in a ring round each, stepping, and the contacts
 * with their cars and walkers. No three.js here; index.ts draws the result.
 */
import type { Roof } from "../car/roof";
import { redHatchback, type VehicleSpec } from "../car/spec";
import {
  ALL_SHAPES,
  BOX_VAN,
  BUGGY,
  BUS,
  CAR_MIX,
  HIGH_VAN,
  PAINTS,
  POLICE_VARIANT,
  RED_CAR,
  paintOf,
  variantOf,
  type CarShape,
} from "../cars/carShapes";
import {
  boxContact,
  circleOutOfBox,
  nearestOnBox,
  resolveCarAgainstBoxes,
  touchPoint,
  isOver,
  wayOf,
  type Box,
  type CarBox,
  type Flying,
  type MovingCar,
} from "../cars/collision";
import {
  FLIGHT_STEP,
  bodyBox,
  bodyHeading,
  bottomHeight,
  pointSpeed,
  type Body,
  type Face,
  type FlightWorld,
  type Push,
} from "../cars/flight";
import {
  SLOT_SPACING,
  crowdSize,
  crowdSlots,
  edgeShares,
  groupPlaces,
  groupSize,
  pickCrowdSlot,
  whoLeaves,
  type BusyPlace,
  type CrowdSlot,
  type Leaver,
} from "./crowd";
import {
  INCIDENT_SPEED,
  createAftermath,
  fromBehind,
  type Around,
  type Standing,
} from "./aftermath";
import {
  DOG_NAMES,
  DOG_RADIUS,
  createClosedPaths,
  cycleOf,
  dogOf,
  dogPlaces,
  type Dog,
} from "./dogWalkers";
import {
  DRIVER_LINES,
  DRIVER_RADIUS,
  type Driver,
  type DriverCue,
  type DriverStage,
} from "./drivers";
import { drives } from "../cars/crashDamage";
import type { Hit } from "../cars/impact";
import type { Probe } from "../perf/frameProfile";
import {
  TRAFFIC_SHARE,
  lanePose,
  trafficShares,
  type Lane,
  type Pose,
  type RoadGraph,
} from "./graph";
import type { WalkEdge } from "./graph";
import { createBlockages } from "./blockage";
import { createHorns, movingOf, type Honk, type PlayerInTraffic } from "./horns";
import type { CrowdLevel } from "./levels";
import {
  PERSON_RADIUS,
  createPedestrian,
  noticeHonk,
  pedestrianMoving,
  pedestrianPose,
  pedestrianState,
  startScold,
  stepPedestrians,
  writeDogHome,
  writePose,
  type Pedestrian,
  type PedestrianEvent,
  type WalkLight,
} from "./pedestrians";
import {
  CLEARS_CARS,
  wreckHeight,
  createPileup,
  type Wreck,
  type WreckEvent,
} from "../cars/pileup";
import type { ProtectTest } from "./protect";
import { createRng, mixSeed } from "../rng";
import type { FenceBetween } from "../street/fenceBetween";
import type { Load } from "../throws/flight";
import { SHOUTS, freshShout, type Shout } from "./shout";
import { awayFrom, nearestOf, partiesOf, roomFor, type Who } from "./share";
import {
  CAR_RING,
  MOST_CARS,
  PEDESTRIAN_RING,
  chooseSlot,
  type CarSlot,
  type Slot,
  createSlotGrid,
  slotsInRing,
  SLOT_METRES,
  trafficSlots,
  type Ring,
} from "./spawn";
import { createLaneRoom, keepsMark, newSplash, reacts, type Splash } from "./splash";
import {
  boxAt,
  boxForPeople,
  carPose,
  createCar,
  halfLength,
  lightsOff,
  stepTraffic,
  viewAhead,
  type CarState,
  type Obstacle,
  type TrafficCar,
  type TrafficLightState,
} from "./traffic";

export interface NpcOptions {
  readonly seed?: number;
  /** True inside a building footprint (the walker's collider). */
  readonly insideFootprint?: (x: number, z: number) => boolean;
  readonly trafficLightState?: TrafficLightState;
  /** The lights for people at crossings; without them people only look out for cars. */
  readonly walkLight?: WalkLight | undefined;
  readonly carRing?: Ring;
  /** Its target is the most people at once; quiet places hold fewer (A-59). */
  readonly pedestrianRing?: Ring;
  /** Shops, schools and bus stops, where more people walk (A-59). */
  readonly busyPlaces?: readonly BusyPlace[];
  /** Called when a traffic car honks (REQ-078), for the sound. */
  readonly onHonk?: (event: HonkEvent) => void;
  /**
   * Called when a person jumps aside from the player's car and shouts (REQ-031) or is hit by water or
   * paint (REQ-096), and when the driver of a hit car (REQ-068) or one who has honked in vain
   * (REQ-078) complains, for the sound.
   */
  readonly onShout?: (event: NpcEvent) => void;
  /** REQ-039: ground height under thrown cars (0 without it). */
  readonly groundAt?: (x: number, z: number) => number;
  /** REQ-039: stops thrown cars at houses, walls and trunks (see FlightWorld). */
  readonly wall?: FlightWorld["wall"];
  /** REQ-041: a thrown car knocks over a post it runs into (see FlightWorld). */
  readonly knock?: FlightWorld["knock"];
  /** REQ-039: most wrecks at once (MAX_WRECKS without it). */
  readonly maxWrecks?: number;
  /** REQ-068: the railings of bridges now, which stop the drivers on foot (A-66). */
  readonly railings?: () => readonly Box[];
  /** CR-09: what stands of the fences near a place now, which stop them, too (breakables.ts). */
  readonly fencesNear?: ((x: number, z: number, reach: number) => readonly Box[]) | undefined;
  /**
   * The fences and hedges. No path leads people through a fence, and nothing pushes them through one
   * (CR-09). Without it nobody has a dog (REQ-087).
   */
  readonly fenceBetween?: FenceBetween | undefined;
  /** REQ-039: a throw, hit, landing, wall hit or scrape of a thrown car. */
  readonly onWreck?: (event: WreckEvent) => void;
  /** Times the traffic, the people and their spawning apart (?profile, tests/perf). */
  readonly profile?: Probe | undefined;
}

/** A reaction of an NPC that has just started (REQ-028); a honk tells more (REQ-078). */
export interface NpcEvent extends Partial<Honk>, Pick<PedestrianEvent, "by" | "who"> {
  readonly kind: "honk" | "pass" | "complain" | "driveOn" | PedestrianEvent["kind"];
  readonly id: number;
  /** Simulated seconds since the start. */
  readonly time: number;
  readonly x: number;
  readonly z: number;
  /** What the bubble of a person or a driver says (REQ-031, REQ-068): the key of its subtitle. */
  readonly line?: Shout | (typeof DRIVER_LINES)[number] | undefined;
}

/** REQ-090: somebody who waits for the bus, gets on or off, or walks away from it. */
export interface Guest extends Pose {
  readonly id: number;
  /** m/s; 0 while they stand. */
  readonly pace: number;
  /** Of their steps, as for a walker. */
  readonly phase: number;
  /** Their clothes (palette.ts). */
  readonly look: number;
  /** How far the right arm is raised (rad). */
  readonly arm: number;
}

export type HonkEvent = NpcEvent & Honk;

/** The state of each NPC, for the test hook (REQ-028). */
export interface NpcStates {
  readonly cars: readonly {
    readonly id: number;
    /** The place of its body in ALL_SHAPES. */
    readonly type: number;
    readonly state: CarState;
    readonly x: number;
    readonly z: number;
    readonly heading: number;
    readonly speed: number;
    /** Metres left on the car's lane. */
    readonly room: number;
    /** 1 while the headlights flash with a long honk, else 0 (REQ-078). */
    readonly flash: number;
  }[];
  readonly pedestrians: readonly {
    readonly id: number;
    readonly state: ReturnType<typeof pedestrianState>;
    readonly x: number;
    readonly z: number;
    readonly heading: number;
    /** The line in the person's speech bubble, null without one (REQ-031). */
    readonly shout: string | null;
    /** The breed of their dog (REQ-087); only people with one have this. */
    readonly dog?: (typeof DOG_NAMES)[Dog];
  }[];
  /** REQ-039: each thrown car. */
  readonly wrecks: readonly {
    readonly id: number;
    /** Centre of the body; `lift` is its lowest corner above the ground, `peak` the highest lift. */
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly heading: number;
    readonly lift: number;
    readonly peak: number;
    /** Metres from where it was hit. */
    readonly thrown: number;
    /** m/s */
    readonly speed: number;
    readonly resting: boolean;
    readonly face: Face;
    /** How high the car is as it lies, or what is left of it under a tank (REQ-082). */
    readonly height: number;
  }[];
  /** REQ-068: each driver who is out of a hit car; `id` is the one of the car. */
  readonly drivers: readonly {
    readonly id: number;
    readonly stage: DriverStage;
    readonly x: number;
    readonly z: number;
    readonly shout: string | null;
  }[];
}

/** So far (m) a driver may get in the next step, or from their car: over its end and beside it. */
const DRIVER_FENCES = 6;

/** Something that lies around (REQ-059). Off the street only people have it in their way. */
export interface Lying extends Box {
  readonly offStreet?: boolean;
  /** The body of a shoved car while it slides: traffic cars stop it, and it pushes them. */
  readonly sliding?: Body;
}

/** REQ-104: a player as the city sees them. */
export interface CityPlayer {
  /** Whom the city names when it tells who drove or honked. */
  readonly who: Who;
  /** The place round which the cars and the people come: the walker or the car. */
  readonly x: number;
  readonly z: number;
  readonly walker?: { readonly x: number; readonly z: number } | undefined;
  readonly car?: MovingCar | undefined;
  /** The vehicle that `car` is; the red car without it. */
  readonly vehicle?: PlayerVehicle | undefined;
  /** The exposed picnic blanket (REQ-035), as a square in the ground plane. */
  readonly picnic?:
    | { readonly x: number; readonly z: number; readonly yaw: number; readonly halfSize: number }
    | undefined;
}

export interface NpcView {
  /** Everybody who plays, in any order. */
  readonly players: readonly CityPlayer[];
  /**
   * REQ-051, REQ-061: the police cars of a chase and whoever is out of a car in the arrest scene.
   * Traffic waits behind them, and people walk round them and jump aside from a moving one.
   */
  readonly police?: readonly (Box & { readonly speed: number })[] | undefined;
  /** REQ-082: how many police cars have dents, and so a shape of their own. */
  readonly dentedPolice?: number | undefined;
  /** REQ-059: what lies on the street: pieces of a felled trunk and shoved parked cars. */
  readonly lying?: readonly Lying[] | undefined;
  /** REQ-090: the guests of the bus who are outside. Water and paint hit them, too (REQ-096). */
  readonly guests?: readonly Guest[] | undefined;
  /**
   * True where a camera sees a place, that of any player. Nothing new appears there and nothing in view is
   * removed (REQ-026). Without it, every place counts as out of view. `halfLength` (m) is that of
   * the vehicle there: a bus is in view when one end of it is.
   */
  readonly canSee?: ((x: number, z: number, halfLength?: number) => boolean) | undefined;
  /** The same for a car, which is drawn farther away than a person; `canSee` without it. */
  readonly canSeeCar?: ((x: number, z: number, halfLength?: number) => boolean) | undefined;
}

/** REQ-098: a car of the street that the player can take. */
export interface TakeableCar {
  readonly id: number;
  /** Its place in the list of src/cars/carShapes.ts, and its paint as sRGB hex. */
  readonly variant: number;
  readonly paint: number;
  readonly box: Box;
  /** 100 for a whole car, less for each hit that it had. */
  readonly health: number;
}

/** A car that a tank has begun to roll over: the contact and its id. */
export interface CrushedCar extends Push {
  readonly id: number;
}

/** The player's car after the contacts with NPC cars, and the car it hit hardest. */
export interface NpcContact<T> {
  readonly car: T;
  /** Closing speed along the contact normal in m/s (0 without a contact). */
  readonly impact: number;
  readonly hit: TrafficCar | undefined;
  /** World [x, z] of the contact on the hit car (the player's car centre without one). */
  readonly point: readonly [number, number];
  /** Unit [x, z] from the hit car towards the player's car ([0, 0] without one). */
  readonly normal: readonly [number, number];
  /** Speed of the hit traffic car on its lane just before the contact, in m/s. */
  readonly hitSpeed: number;
  /** REQ-039: the thrown car the player's car touched instead of a traffic car. */
  readonly wreck: Wreck | undefined;
}

/** What the traffic needs to know of the player's vehicle (REQ-058). */
export type PlayerVehicle = Pick<VehicleSpec, "length" | "width" | "mass" | "crushes" | "soft">;

/** The players of a spawn check, and into how many parts the limits of the city fall now. */
interface City {
  readonly view: NpcView;
  readonly players: readonly CityPlayer[];
  readonly parties: number;
}

/** Longest simulation step in s; longer frames are split. */
const MAX_STEP = 1 / 30;
/** Seconds between spawn checks. */
const SPAWN_PERIOD = 0.25;
/** So many cars come at most in a spawn check once the ring is filled. */
const TOP_UP = 2;
/** Spawn tries per check for people: enough to follow a fast car. */
const PERSON_TRIES = 12;
/** A new car keeps this far (m) from other cars, on a main street more; a new person from others. */
const CAR_SPACING = 25;
const MAIN_SPACING = 35;
/** ... but only so far from a car that comes towards it there: each direction has its own lane. */
const ONCOMING_SPACING = 10;
/** REQ-028: ... and to one that goes round something on the other lane, or turns round. */
const PASSING_SPACING = 40;
/** ... and so far from one that stands in its direction: nobody joins a queue out of nothing. */
const QUEUE_SPACING = 80;
const PERSON_SPACING = 3;
/** Where somebody is in its place, a new car comes so far (m) along the lane from there. */
const ASIDE_OF_PEOPLE = [3, -3, 6, -6];
/** So much room (m) is between their body and the outline of a car. */
const PEOPLE_ROOM = 0.2;
const outlineOf = (variants: readonly number[]) => {
  const shapes = variants.map((variant) => ALL_SHAPES[variant] as CarShape);
  return {
    halfLength: Math.max(...shapes.map(({ length }) => length)) / 2,
    halfWidth: Math.max(...shapes.map(({ width }) => width)) / 2,
  };
};
/** The longest and widest car of the usual mix. */
const OUTLINE = outlineOf(CAR_MIX);
/** REQ-103, A-400: the types that come late among as many new cars as CAR_MIX has. */
const LATE_MIX: readonly number[] = [
  ...[RED_CAR, RED_CAR, RED_CAR, RED_CAR, BUGGY, BUGGY, BUGGY, BUGGY],
  ...[BUS, HIGH_VAN, BOX_VAN],
];
/** REQ-103: a type that takes only the lanes on which it fits. */
interface LongType {
  readonly outline: ReturnType<typeof outlineOf>;
  /** So many at most, on main streets only or on all. */
  readonly most: number;
  readonly mainOnly: boolean;
}
const LONG_TYPES: ReadonlyMap<number, LongType> = new Map([
  [BUS, { outline: outlineOf([BUS]), most: 2, mainOnly: true }],
  [HIGH_VAN, { outline: outlineOf([HIGH_VAN]), most: Infinity, mainOnly: false }],
  [BOX_VAN, { outline: outlineOf([BOX_VAN]), most: Infinity, mainOnly: false }],
]);
/** True when a car of this half length (m) at this place is in view of somebody. */
type Shows = (slot: CarSlot, halfLength: number) => boolean;
/** So much room (m) is between a new one of them and both ends of its lane. */
const LONG_ROOM = { behind: 1, ahead: 15 };
/** A car that the tests send is this far (m) from the others. */
const SEND_ROOM = 16;
/** A new person, and their dog, keeps so much room (m) between their body and what stands there. */
const START_ROOM = 0.1;
/** REQ-091: above the numbers of the start so many come at most in a spawn check ... */
const NEWCOMERS = { people: 4, cars: 1 };
/** ... and so many leave when the numbers fall ... */
const LEAVERS = { people: 3, cars: 1 };
/** ... from farther away than this (m), once so many checks in a row found them out of view (2 s). */
const LEAVE_FROM = 120;
/** REQ-028: a car that has stood so long (s) in a jam no longer counts as one of the traffic ... */
const JAM_SECONDS = 10;
/** ... and after this time (s) it goes, when it is out of view and so far (m) from every player. */
const JAM_LEAVES = 40;
const JAM_AWAY = 60;
/** While cars stand in a jam, at most so many times as many are there. */
const JAM_MORE = 1.5;
/** REQ-104: while the players are apart, a car leaves only from farther away than this (m). */
const LEAVE_APART = 200;
const UNSEEN_CHECKS = 8;
/** REQ-026, A-341: this near (m) to a place on its lanes the player is on a main street. */
const ON_MAIN: Pick<Ring, "min" | "max"> = { min: 0, max: 40 };
/**
 * A-342: a main street has room for a car on so many metres of its lanes, any other street on so many:
 * with more, the cars around the start point stand for minutes at its crossings. The side streets far
 * ahead of a fast player count less: with more, they would be busier than a main street.
 */
const ROOM = { main: 40, side: 105, met: 320 };
/** The streets always have room for so many cars. */
const LEAST_ROOM = 20;
/** On a main street at most this share of the cars is in its side streets. */
const SIDE_CARS = 1 / 3;
/** Who is elsewhere sees little of a main street nearby: so many times fewer cars come there. */
const OFF_MAIN = 4;
/** From this speed (m/s), 30 km/h, on more cars come ahead of the player: so many times as many. */
const FAST = 30 / 3.6;
const AHEAD = 3;
/** REQ-091: a car farther from the player than this (m) decides only in every third step. */
const FAR_THINK = 100;
const FAR_BEAT = 3;
/** A car slower than this (m/s) stands. */
const STANDS = 0.5;
/** Metres of lane that a new car needs ahead of it. */
const STOP_ROOM = 15;
/** The walker as an obstacle for cars. */
const WALKER_RADIUS = 0.5;
/** The walker for the drivers of hit cars, who step aside (REQ-068). */
const WALKER_BOX = { heading: 0, halfLength: 0.3, halfWidth: 0.3, speed: 0 };
/** A shoved car that touches a traffic car slower than this (m/s) only stops at it. */
const SOFT_TOUCH = 0.5;
/** Seconds an NPC car stands still after the player's car hit it. */
const STALL_SECONDS = 3;
/** ... and at least so long after its driver is in the car again (REQ-088). */
const START_SECONDS = 1;
/** REQ-098: a slower car (m/s) stands for the player who takes it. */
export const TAKE_SPEED = 3 / 3.6;
/** REQ-098: a driver without a car stays while the player is this near (m). */
const ROBBED_STAYS = 60;
/** The event list keeps this many of the latest events. */
const MAX_EVENTS = 64;

/**
 * A thrown car as a danger for people (REQ-039): the direction it moves in, its speed and the
 * half width of the band its footprint sweeps across that direction.
 */
function threatOf(box: Box & { readonly vx: number; readonly vz: number }) {
  const heading = Math.atan2(box.vx, box.vz);
  const turn = box.heading - heading;
  const halfWidth =
    box.halfLength * Math.abs(Math.sin(turn)) + box.halfWidth * Math.abs(Math.cos(turn));
  return { x: box.x, z: box.z, heading, speed: Math.hypot(box.vx, box.vz), halfWidth };
}

const onRoad = ({ offStreet }: Lying) => !offStreet;

/** REQ-096: a driver goes on with what they do; they shake off the water where they stand. */
function mayReact({ stage, fleeing, pace }: Driver) {
  if (fleeing || stage === "smoke" || stage === "in" || stage === "ready") return "never";
  return pace > 0 ? "later" : "now";
}

/** Without other word nobody has to stay. */
const nobodyStays: ProtectTest = () => false;
/** REQ-090: so many people from the bus may join a crowd that is complete; it shrinks by itself. */
export const MORE_ADOPTED = 16;
/** People on foot walk round a guest as round a thing of this size (m). */
const GUEST_BOX = { heading: 0, halfLength: 0.2, halfWidth: 0.2 };
/** They walk so far (m) to the right of the middle of the path, and from this pace on (m/s). */
const ADOPTED = { side: 0.45, pace: 1.1 } as const;

/** The place of the person at hand. */
const spot: Pose = { x: 0, z: 0, heading: 0 };

export function createNpcSimulation(graph: RoadGraph, options: NpcOptions = {}) {
  const { profile } = options;
  const seed = options.seed ?? 1;
  const rng = createRng(seed);
  // People draw their own numbers, so their count (low or high quality) never changes the cars.
  const crowdRng = createRng(mixSeed(seed, 26));
  const pick = (count: number) => rng.int(count);
  // REQ-103: the late types draw their own numbers, too: without them the cars are the same.
  const lateRng = createRng(mixSeed(seed, 103));
  /** Those that may come, and the lanes that each long one takes. */
  const admitted = new Set<number>();
  const longWays = new Map<number, ReadonlySet<number>>();
  /** The long ones that were drawn and wait for a place with room for them. */
  const due = new Set<number>();
  const { fenceBetween } = options;
  const closed = fenceBetween && createClosedPaths(graph.walk, fenceBetween);
  const inside = options.insideFootprint ?? (() => false);
  const lights = options.trafficLightState ?? lightsOff;
  const carRing = options.carRing ?? CAR_RING;
  const { along = carRing } = carRing;
  const personRing = options.pedestrianRing ?? PEDESTRIAN_RING;
  /** REQ-091: the numbers of the start, and those that hold now. */
  const start: CrowdLevel = { people: personRing.target, cars: carRing.target };
  let wanted: CrowdLevel & { readonly grows: boolean; readonly stays: ProtectTest } = {
    ...{ ...start, grows: true, stays: nobodyStays },
  };
  /** True from a fall of the numbers until the crowd and the traffic have reached them. */
  let shrinks = false;
  /** Meanwhile: for how many checks each one has been far away and out of view. */
  let unseen = new Map<number, number>();
  const mostNow = (kind: keyof CrowdLevel) =>
    wanted.grows ? wanted[kind] : Math.min(wanted[kind], start[kind]);
  // A new car already drives, so it needs room to stop before the junction at the end of its lane.
  const roomToStop = ({ ref, at }: Slot) => (graph.lanes[ref] as Lane).length - at >= STOP_ROOM;
  const carSlots = trafficSlots(graph);
  const mainGrid = createSlotGrid(carSlots.main.filter(roomToStop));
  const sideGrid = createSlotGrid(carSlots.side.filter(roomToStop));
  const shares = trafficShares(graph);
  const walkingSlots = crowdSlots(graph, options.busyPlaces ?? []);
  const walkGrid = createSlotGrid(walkingSlots);
  const busy = edgeShares(graph, walkingSlots);
  let cars: TrafficCar[] = [];
  /** The police cars that a tank has rolled over so far. */
  let policeTaken = 0;
  let people: Pedestrian[] = [];
  let nextId = 1;
  /** REQ-096: the marks of those who are no pedestrians, by their number. */
  const marks = { driver: new Map<number, Splash>(), guest: new Map<number, Splash>() };
  let guests: readonly Guest[] = [];
  const laneRoom = createLaneRoom(graph.lanes);
  /** REQ-028: what the drivers know of blocked streets. */
  const blockages = createBlockages(graph);
  let clock = SPAWN_PERIOD;
  /** The steps so far. */
  let ticks = 0;
  /** Where each player was at the last spawn check, by their number. */
  let checked = new Map<number, Pick<Pose, "x" | "z">>();
  let time = 0;
  const events: NpcEvent[] = [];
  /** The row of the last short shout of a jump. */
  let lastShout = -1;
  /** Crashes reported since the last step. */
  let crashes: { x: number; z: number }[] = [];
  /** The cars that were passing after the last step. */
  let passing = new Set<number>();
  // REQ-039: thrown cars, stepped at a fixed 60 Hz whatever the frame time.
  const groundAt = options.groundAt ?? (() => 0);
  const flightWorld: FlightWorld = {
    groundAt,
    ...(options.wall && { wall: options.wall }),
    ...(options.knock && { knock: options.knock }),
  };
  const pileup = createPileup(
    flightWorld,
    (event) => {
      // People nearby stop and look at a chain hit as at the player's crash (REQ-028).
      if (event.kind === "thrown") crashes.push({ x: event.x, z: event.z });
      const wreck = pileup.wrecks.find(({ id }) => id === event.id);
      if (wreck && event.kind !== "scrape") aftermath.hit(event, wreck.body);
      options.onWreck?.(event);
    },
    options.maxWrecks,
    // REQ-088: no car disappears beside its driver.
    (id) => aftermath.isOut(id),
  );
  let flightClock = 0;
  // REQ-068: the damage, the drivers and the way back into the traffic.
  const aftermath = createAftermath(graph, flightWorld, inside, (cue, taken) => {
    const { driver } = cue;
    const { id, x, z } = driver;
    // The long lines are about a crash, not about a car that is gone (REQ-098).
    if (!taken && hear?.(cue)) {
      driver.shouting = 0;
      record("complain", id, x, z);
    } else options.onShout?.(record("complain", id, x, z, { line: DRIVER_LINES[driver.line] }));
  });
  /** REQ-088: whoever speaks the lines of the drivers in place of the short ones. */
  let hear: ((cue: DriverCue) => boolean) | undefined;
  /**
   * REQ-088: the hit cars that stay on their lane until their driver is in again, and where they
   * were hit: from -1 (rear) to 1 (front).
   */
  const standing = new Map<number, number>();

  const horns = createHorns({
    seed,
    view: (car, thing) => viewAhead(graph, cars, car, lights, thing),
    onHonk(car, { x, z }, honk) {
      const event = { ...record("honk", car.id, x, z, honk), ...honk };
      options.onHonk?.(event);
    },
    onGiveUp(car, { x, z }) {
      const event = record("complain", car.id, x, z);
      options.onShout?.(event);
    },
  });

  function record(
    kind: NpcEvent["kind"],
    id: number,
    x: number,
    z: number,
    more?: Honk | Pick<NpcEvent, "line" | "by" | "who">,
  ) {
    const event: NpcEvent = { kind, id, time, x, z, ...more };
    events.push(event);
    if (events.length > MAX_EVENTS) events.shift();
    return event;
  }

  const seesCar = ({ canSee, canSeeCar = canSee }: NpcView, x: number, z: number, half?: number) =>
    canSeeCar?.(x, z, half) ?? false;

  const isMain = ({ share }: Pick<CarSlot, "share">) => share === TRAFFIC_SHARE.main;
  /** A car in another street than a main street. */
  const isAside = ({ lane }: TrafficCar) => shares[lane] !== TRAFFIC_SHARE.main;

  /** REQ-026: where the cars around this player are: how far away, and on which side more of them. */
  function trafficAround({ x, z, car }: CityPlayer) {
    const onMain = slotsInRing(mainGrid, x, z, ON_MAIN).length > 0;
    const fast = car !== undefined && Math.abs(car.speed) >= FAST;
    const [aside, ahead] = car ? wayOf(car) : [0, 0];
    const back = car && car.speed < 0 ? -1 : 1;
    const isAhead = (at: Pick<Pose, "x" | "z">) =>
      ((at.x - x) * aside + (at.z - z) * ahead) * back > 0;
    /** The cars of a main street are worth their place far away, but not behind a fast player. */
    const goesFar = (at: Pick<Pose, "x" | "z">) => onMain && (!fast || isAhead(at));
    /** In every street a fast player soon meets those who come towards them from far away. */
    const isMet = (at: Pick<Pose, "x" | "z">) => fast && isAhead(at);
    const comes = (slot: CarSlot) =>
      (x - slot.x) * Math.sin(slot.heading) + (z - slot.z) * Math.cos(slot.heading) > 0;
    return {
      onMain,
      weightOf: (slot: CarSlot) =>
        (isMain(slot) && !onMain ? slot.share / OFF_MAIN : slot.share) *
        (fast && isAhead(slot) ? AHEAD : 1),
      /** Beyond this distance (m) a car at this place on this lane goes. */
      despawn: (at: Pose, lane: number) =>
        isMet(at) || (shares[lane] === TRAFFIC_SHARE.main && goesFar(at))
          ? along.despawn
          : carRing.despawn,
      /** The places in the ring, and also those farther away along a main street or ahead of a fast player. */
      slots() {
        const { min, max } = carRing;
        const far = onMain ? along.max : max;
        const main = slotsInRing(mainGrid, x, z, { min, max: far }).filter(
          (slot) => Math.hypot(slot.x - x, slot.z - z) <= max || goesFar(slot),
        );
        const side = slotsInRing(sideGrid, x, z, carRing);
        const met = fast
          ? slotsInRing(sideGrid, x, z, { min: max, max: along.max }).filter(
              (slot) => isAhead(slot) && comes(slot),
            )
          : [];
        return { main, side, met };
      },
    };
  }

  /** The cars or people of whom this player is the nearest one. */
  const ownOf = <T>(
    all: readonly T[],
    poseOf: (one: T) => Pose,
    { players }: City,
    one: CityPlayer,
  ) =>
    players.length === 1 ? all : all.filter((each) => nearestOf(players, poseOf(each)) === one);
  const poseOfCar = (car: TrafficCar) => carPose(graph, car);
  /** REQ-026: the cars that drive: those in a jam do not take the places of others. */
  const drivingCars = () => cars.filter(({ jammed = 0 }) => jammed <= JAM_SECONDS);
  const poseOfPerson = (person: Pedestrian) => writePose(graph.walk, person, spot);

  /** The places for cars round a player, and how many cars their streets have room for. */
  function carPlaces(around: ReturnType<typeof trafficAround>) {
    const { main, side, met } = around.slots();
    const holds =
      SLOT_METRES * (main.length / ROOM.main + side.length / ROOM.side + met.length / ROOM.met);
    return { main, side: [...side, ...met], holds: Math.max(LEAST_ROOM, Math.round(holds)) };
  }

  interface PlayerRing extends ReturnType<typeof carPlaces> {
    readonly player: CityPlayer;
    readonly around: ReturnType<typeof trafficAround>;
  }

  /** REQ-104: fills the streets of a party up to its part of the cars. */
  function populateParty(city: City, party: readonly CityPlayer[]) {
    const driving = drivingCars();
    const mine = party.reduce((sum, one) => sum + ownOf(driving, poseOfCar, city, one).length, 0);
    const limit = Math.floor(mostNow("cars") / city.parties);
    const few = Math.max(Math.floor(start.cars / city.parties), mine + NEWCOMERS.cars);
    // Those who have more than their part keep it until nobody sees some of them go.
    const all = mostNow("cars");
    // No more than can be drawn.
    const places = Math.max(all, Math.min(MOST_CARS, Math.floor(JAM_MORE * all)));
    const free = Math.min(all - (driving.length - mine), mine + places - cars.length);
    const most = Math.min(mine === 0 ? limit : Math.min(limit, few), free);
    if (mine >= most) return;
    const rings = party.map((player): PlayerRing => {
      const around = trafficAround(player);
      return { player, around, ...carPlaces(around) };
    });
    rings.forEach((ring, at) => {
      const now = rings.map(({ player, holds }) => ({
        own: ownOf(drivingCars(), poseOfCar, city, player).length,
        holds,
      }));
      populateCars(city, ring, roomFor(most, now, at));
    });
  }

  /** Fills the streets round a player up to `most` cars, or as many as they have room for. */
  function populateCars(
    city: City,
    { player, around, main, side, holds }: PlayerRing,
    most: number,
  ) {
    const { players, view } = city;
    const own = ownOf(drivingCars(), poseOfCar, city, player);
    // An empty ring (at the start or after a jump) fills at once, otherwise it tops up slowly.
    // A ring that is filled at once may put cars in view; a top-up may not.
    const fills =
      own.length === 0 && cars.every((car) => awayFrom([player], poseOfCar(car)) > along.despawn);
    const { onMain, weightOf } = around;
    const target = Math.min(most, holds);
    const room = target - own.length;
    if (room <= 0) return;
    let sideRoom = onMain ? Math.ceil(target * SIDE_CARS) - own.filter(isAside).length : Infinity;
    const others = cars.map((car) => ({ pose: poseOfCar(car), stands: car.speed < STANDS }));
    const things = [
      ...pileup.wrecks.map(({ body }) => body),
      ...(view.police ?? []),
      ...(view.lying ?? []).filter(onRoad),
    ];
    // REQ-028: these cars need a part of the other lane, and nobody appears there.
    const passing = cars
      .filter(({ pass, asksWay, turn }) => pass ?? asksWay ?? turn)
      .map(poseOfCar);
    const apart = (slot: Slot, { x, z }: Pick<Pose, "x" | "z">) =>
      Math.hypot(x - slot.x, z - slot.z);
    /** True when there is room at the place beside a car. */
    const isFree = (slot: CarSlot, pose: Pose, stands: boolean) => {
      if (!isMain(slot)) return apart(slot, pose) >= CAR_SPACING;
      const comes = Math.cos(pose.heading - slot.heading) < 0;
      const along = stands ? QUEUE_SPACING : MAIN_SPACING;
      return apart(slot, pose) >= (comes ? ONCOMING_SPACING : along);
    };
    /** Somebody would see it appear. What one player sees does not fill because another one is new there. */
    const shows = (slot: CarSlot, half?: number) =>
      !(fills && nearestOf(players, slot) === player) && seesCar(view, slot.x, slot.z, half);
    const isOpen = (slot: CarSlot) =>
      !shows(slot) &&
      awayFrom(players, slot) >= carRing.min &&
      others.every(({ pose, stands }) => isFree(slot, pose, stands)) &&
      things.every((thing) => apart(slot, thing) >= CAR_SPACING) &&
      passing.every((pose) => apart(slot, pose) >= PASSING_SPACING) &&
      blockages.roadLeft(slot.ref, slot.at) === Infinity;
    /** The place, or one near it on the lane, so that the car stands on nobody. */
    const clearOfPeople = (slot: CarSlot) => {
      if (!isOnSomebody(slot)) return slot;
      const lane = graph.lanes[slot.ref] as Lane;
      return ASIDE_OF_PEOPLE.map((by): CarSlot => {
        const at = slot.at + by;
        return { ...slot, at, ...lanePose(lane, at) };
      }).find((one) => one.at >= 0 && roomToStop(one) && isOpen(one) && !isOnSomebody(one));
    };
    let free = [...main, ...side].filter(isOpen);
    for (let i = 0; i < (fills ? room : Math.min(room, TOP_UP)); i++) {
      if (sideRoom <= 0) free = free.filter(isMain);
      // Along a main street the cars are everywhere alike, elsewhere more of them are near the player.
      let slot: CarSlot | undefined;
      while (!slot) {
        const chosen = chooseSlot(free, player.x, player.z, pick, onMain ? 1 : 3, weightOf);
        if (!chosen) return;
        slot = clearOfPeople(chosen);
        if (!slot) free = free.filter((other) => other !== chosen);
      }
      const place = slot;
      if (!isMain(place)) sideRoom -= 1;
      free = free.filter((other) => isFree(other, place, false));
      others.push({ pose: place, stands: false });
      startCar(place, shows);
    }
  }

  /** REQ-026, REQ-087: true when a car at this place would stand on somebody or on a dog. */
  function isOnSomebody({ x, z, heading }: CarSlot, outline = OUTLINE) {
    const box = { x, z, heading, ...outline };
    const isIn = (at: Pick<Pose, "x" | "z">, radius = PERSON_RADIUS) =>
      circleOutOfBox(at.x, at.z, radius + PEOPLE_ROOM, box) !== undefined;
    const isOn = (person: Pedestrian) => {
      if (isIn(writePose(graph.walk, person, spot))) return true;
      if (person.dog === 0) return false;
      writeDogHome(graph.walk, person, spot);
      return isIn(spot, DOG_RADIUS);
    };
    return people.some(isOn) || guests.some((guest) => isIn(guest));
  }

  /**
   * REQ-103: this type has room at this place; a long one also finds its way from there, and is not
   * one too many.
   */
  function fits(type: number, slot: CarSlot) {
    const long = LONG_TYPES.get(type);
    if (!long) return !isOnSomebody(slot);
    const { outline, most, mainOnly } = long;
    const { length } = graph.lanes[slot.ref] as Lane;
    const behind = slot.at - outline.halfLength >= LONG_ROOM.behind;
    const ahead = length - slot.at - outline.halfLength >= LONG_ROOM.ahead;
    if (!behind || !ahead || (mainOnly && !isMain(slot))) return false;
    if (!longWays.get(type)?.has(slot.ref)) return false;
    const same = [...cars, ...pileup.wrecks].filter(({ variant }) => variant === type);
    return same.length < most && !isOnSomebody(slot, outline);
  }

  /**
   * REQ-103: the late type that comes in place of the next car; undefined for most. A long one waits for
   * a place where both of its ends are out of view (REQ-026).
   */
  function lateTypeAt(slot: CarSlot, shows: Shows): number | undefined {
    if (admitted.size === 0) return undefined;
    const drawn = LATE_MIX[lateRng.int(CAR_MIX.length)];
    const comes = drawn !== undefined && admitted.has(drawn);
    if (comes && LONG_TYPES.has(drawn)) due.add(drawn);
    const [long] =
      [...LONG_TYPES].find(
        ([type, { outline }]) =>
          due.has(type) && !shows(slot, outline.halfLength) && fits(type, slot),
      ) ?? [];
    if (long !== undefined) due.delete(long);
    return long ?? (comes && !LONG_TYPES.has(drawn) ? drawn : undefined);
  }

  function startCar(slot: CarSlot, shows: Shows) {
    const usual = variantOf(rng.int(CAR_MIX.length));
    const paint = rng.int(PAINTS.length);
    addCar(slot, lateTypeAt(slot, shows) ?? usual, paint);
  }

  function addCar(slot: CarSlot, variant: number, paint: number) {
    const lane = graph.lanes[slot.ref];
    const start = {
      id: nextId++,
      lane: slot.ref,
      s: slot.at,
      speed: 0.6 * (lane?.speed ?? 0),
      variant,
      paint: paintOf(variant, paint),
    };
    cars.push(createCar(graph, start, pick, longWays.get(variant)));
  }

  /**
   * Starts one person or a small group somewhere along one of the slots, at most `room` people.
   * They start out of view and outside the near edge of the ring; after a jump also in view.
   */
  function spawnPeople(
    slots: readonly CrowdSlot[],
    { players, view }: City,
    player: CityPlayer,
    room: number,
    jumped: boolean,
    taken: readonly Box[],
  ) {
    const slot = pickCrowdSlot(slots, player.x, player.z, crowdRng.next);
    if (!slot || closed?.(slot.ref, false)) return;
    const forward = crowdRng.next() < 0.5;
    const length = graph.walk.edges[slot.ref]?.length ?? 0;
    const along = Math.min(length, slot.at + crowdRng.range(0, SLOT_SPACING));
    const from = forward ? along : length - along;
    const speed = crowdRng.range(1.1, 1.6);
    const side = crowdRng.range(0.35, 0.6);
    const size = Math.min(groupSize(crowdRng.next), room);
    const alone = size === 1;
    let first: Pedestrian | undefined;
    for (const place of groupPlaces(size, side)) {
      const look = crowdRng.int(2 ** 30);
      const t = Math.max(0, from - place.back);
      const person = createPedestrian(nextId, slot.ref, t, forward, speed, place.side, look);
      const at = pedestrianPose(graph.walk, person);
      const { x, z } = at;
      const mayShow = jumped && nearestOf(players, at) === player;
      const seen = !mayShow && (view.canSee?.(x, z) ?? false);
      if (seen || inside(x, z) || awayFrom(players, at) < personRing.min) continue;
      if (taken.some((box) => circleOutOfBox(x, z, PERSON_RADIUS + START_ROOM, box))) continue;
      if (first) {
        // Everybody else is PERSON_SPACING from the first one, so there is room beside and behind them.
        person.mate = first;
        person.back = place.back;
      } else {
        if (crowded(x, z)) return;
        first = person;
      }
      nextId++;
      giveDog(person, alone, taken);
      people.push(person);
    }
  }

  /**
   * REQ-087: some new people have a dog, where it stands in nothing. It takes no number of the crowd, so
   * the same seed starts the same people as without dogs.
   */
  function giveDog(person: Pedestrian, alone: boolean, taken: readonly Box[]) {
    if (!closed) return;
    const living = people.flatMap(({ dog }) => (dog > 0 ? [dog] : []));
    if (living.length >= dogPlaces(personRing.target)) return;
    const dog = dogOf(person.look, alone, living);
    if (dog === 0 || closed(person.edge, true)) return;
    writeDogHome(graph.walk, person, spot);
    if (taken.some((box) => circleOutOfBox(spot.x, spot.z, DOG_RADIUS + START_ROOM, box))) return;
    person.dog = dog;
    person.cycle = cycleOf(person.look);
  }

  /** True when somebody is nearer than PERSON_SPACING to (x, z). */
  function crowded(x: number, z: number) {
    return people.some((other) => {
      const there = writePose(graph.walk, other, spot);
      return Math.hypot(there.x - x, there.z - z) < PERSON_SPACING;
    });
  }

  /** All vehicles, and what lies around: nobody starts in it. */
  function takenPlaces({ players, view }: City): Box[] {
    return [
      ...players.flatMap((player) => vehicleBox(player) ?? []),
      ...carBoxes(),
      ...lowWrecks(),
      ...(view.police ?? []),
      ...(view.lying ?? []),
    ];
  }

  /** The walking places round a party, each one once. */
  const walkRing = (party: readonly CityPlayer[]) => {
    const rings = party.map(({ x, z }) => slotsInRing(walkGrid, x, z, personRing));
    return { rings, all: party.length === 1 ? rings.flat() : [...new Set(rings.flat())] };
  };

  /** Fills the rings of a party with as many people as its streets hold (A-59). */
  function populatePeople(
    city: City,
    party: readonly CityPlayer[],
    jumps: ReadonlySet<CityPlayer>,
  ) {
    const { rings, all } = walkRing(party);
    const [most, usual] = [mostNow("people") / city.parties, start.people / city.parties].map(
      Math.floor,
    ) as [number, number];
    const own = () => party.map((one) => ownOf(people, poseOfPerson, city, one).length);
    const limit = crowdSize(all, most, usual);
    party.forEach((player, at) => {
      const ring = rings[at] as CrowdSlot[];
      const counts = own();
      const mine = counts[at] as number;
      const jumped = jumps.has(player);
      const room = roomFor(
        limit,
        counts.map((count, i) => ({
          own: count,
          holds: crowdSize(rings[i] as CrowdSlot[], most, usual),
        })),
        at,
      );
      const free = mostNow("people") - (people.length - mine);
      const full = Math.min(crowdSize(ring, most, usual), room, free);
      const few = Math.max(crowdSize(ring, usual, usual), mine + NEWCOMERS.people);
      const target = jumped ? full : Math.min(full, few);
      if (mine >= target) return;
      const taken = takenPlaces(city);
      const tries = jumped ? 4 * target : PERSON_TRIES;
      const before = people.length;
      const left = () => target - mine - (people.length - before);
      for (let i = 0; i < tries && left() > 0; i++) {
        spawnPeople(ring, city, player, left(), jumped, taken);
      }
    });
  }

  /**
   * REQ-091: after a fall of the numbers some of those leave who are too many. REQ-104: so do some of
   * those of a party that has more than its part, when the players go apart.
   */
  function shrink(city: City, parties: readonly (readonly CityPlayer[])[]) {
    const before = unseen;
    unseen = new Map();
    // All parties, also after one that has too many.
    shrinks = parties.map((party) => shrinkParty(city, party, before)).includes(true);
  }

  /**
   * Those go who are far away, out of view for a while, and busy with nothing. People who walk together
   * go together. True while there are too many.
   */
  function shrinkParty(
    city: City,
    party: readonly CityPlayer[],
    before: ReadonlyMap<number, number>,
  ): boolean {
    const { players, view } = city;
    const own = {
      cars: party.flatMap((one) => ownOf(drivingCars(), poseOfCar, city, one)),
      people: party.flatMap((one) => ownOf(people, poseOfPerson, city, one)),
    };
    const part = (limit: number) => Math.floor(limit / city.parties);
    const tooMany = {
      people:
        own.people.length - crowdSize(walkRing(party).all, part(wanted.people), part(start.people)),
      cars: own.cars.length - part(wanted.cars),
    };
    if (tooMany.people <= 0 && tooMany.cars <= 0) return false;
    /** How far away somebody is whom nobody would miss; undefined for all others. */
    const awayOf = (id: number, at: Pose, seen: boolean, from = LEAVE_FROM) => {
      const away = awayFrom(players, at);
      if (away <= from || seen) return undefined;
      const checks = (before.get(id) ?? 0) + 1;
      unseen.set(id, checks);
      return checks > UNSEEN_CHECKS && !wanted.stays(id) ? away : undefined;
    };
    const leave = (kind: keyof CrowdLevel, free: readonly Leaver[]) =>
      whoLeaves(free, Math.min(LEAVERS[kind], tooMany[kind]));

    const groups = new Map<Pedestrian, { ids: number[]; away: number }>();
    for (const person of own.people) {
      const pose = writePose(graph.walk, person, spot);
      const away = awayOf(person.id, pose, view.canSee?.(pose.x, pose.z) ?? false);
      const group = groups.get(person.mate ?? person) ?? { ids: [], away: Infinity };
      groups.set(person.mate ?? person, group);
      group.ids.push(person.id);
      // One who has to stay keeps the whole group.
      group.away = Math.min(group.away, away !== undefined && isIdle(person) ? away : 0);
    }
    const walkers = leave(
      "people",
      [...groups.values()].filter(({ away }) => away > 0),
    );
    const from = city.parties > 1 ? LEAVE_APART : LEAVE_FROM;
    const free = own.cars.flatMap((car): Leaver[] => {
      const pose = poseOfCar(car);
      const away = awayOf(car.id, pose, seesCar(view, pose.x, pose.z, halfLength(car)), from);
      return away !== undefined && isPlainTraffic(car) ? [{ ids: [car.id], away }] : [];
    });
    const gone = leave("cars", free);
    people = people.filter(({ id }) => !walkers.has(id));
    cars = cars.filter(({ id }) => !gone.has(id));
    return true;
  }

  /** Somebody who only walks along: no crossing, no reaction, nothing to say and no mark. */
  function isIdle(person: Pedestrian): boolean {
    const state = pedestrianState(graph.walk, person);
    const walks = state === "walk" || state === "jog" || state === "pause";
    return walks && person.shouting <= 0 && person.splash === undefined;
  }

  /** A car that was not hit, holds no junction and has nothing to do with anybody. */
  function isPlainTraffic({ id, stalled, reserved, pass, turn, honking }: TrafficCar): boolean {
    const free = stalled <= 0 && honking <= 0 && reserved === undefined && !pass && !turn;
    return free && !aftermath.battered.has(id);
  }

  /** REQ-028: the last resort for a car that does not get out of a jam, where nobody can see it. */
  function leavesJam({ view, players }: City, car: TrafficCar, pose: Pose): boolean {
    if ((car.jammed ?? 0) <= JAM_LEAVES || aftermath.battered.has(car.id)) return false;
    return awayFrom(players, pose) >= JAM_AWAY && !seesCar(view, pose.x, pose.z, halfLength(car));
  }

  function populate(view: NpcView) {
    // The same order in each list, so that a list in another order gives the same city.
    const players = view.players.toSorted((a, b) => a.who.id - b.who.id);
    const parties = partiesOf(players);
    const city: City = { view, players, parties: parties.length };
    const rings = players.map((player) => ({ player, despawn: trafficAround(player).despawn }));
    cars = cars.filter((car) => {
      const pose = poseOfCar(car);
      const isNear = ({ player, despawn }: (typeof rings)[number]) =>
        awayFrom([player], pose) <= despawn(pose, car.lane);
      if (leavesJam(city, car, pose)) return false;
      return rings.some(isNear) || seesCar(view, pose.x, pose.z, halfLength(car));
    });
    people = people.filter((person) => {
      const pose = writePose(graph.walk, person, spot);
      const near = awayFrom(players, pose) <= personRing.despawn;
      return near || (view.canSee?.(pose.x, pose.z) ?? false);
    });
    // After a jam all of its cars drive again: then there are too many, too.
    const tooMany = drivingCars().length > wanted.cars;
    if (shrinks || tooMany || parties.length > 1) shrink(city, parties);
    // Without the first of their group people walk on alone.
    const here = new Set(people);
    for (const person of people) {
      if (!person.mate || here.has(person.mate)) continue;
      person.mate = undefined;
      person.back = undefined;
    }
    // The start and a jump of a player change the whole picture: their ring fills at once and may put
    // people in view. Otherwise nobody appears in view, also where no one was before.
    const jumps = new Set(
      players.filter((player) => {
        const last = checked.get(player.who.id);
        return !last || awayFrom([last], player) > personRing.min;
      }),
    );
    checked = new Map(players.map(({ who, x, z }) => [who.id, { x, z }]));
    for (const party of parties) populateParty(city, party);
    for (const party of parties) populatePeople(city, party, jumps);
  }

  /** The vehicle of a player as a box; undefined for somebody on foot. */
  function vehicleBox({ car, vehicle = redHatchback }: CityPlayer) {
    return car && { ...car, halfLength: vehicle.length / 2, halfWidth: vehicle.width / 2 };
  }

  /** A player as the drivers see them: the vehicle, and the walker or the picnic blanket. */
  function asDriversSee(player: CityPlayer): PlayerInTraffic {
    const { car, walker, picnic } = player;
    const box = vehicleBox(player);
    const body = car &&
      box && {
        ...{ x: car.x, z: car.z, radius: box.halfLength, player: true, speed: car.speed },
        box: { heading: car.heading, halfLength: box.halfLength, halfWidth: box.halfWidth },
      };
    const blanket = picnic && {
      ...{ x: picnic.x, z: picnic.z, radius: picnic.halfSize * Math.SQRT2 },
      ...{ player: true, speed: 0, stopAtContact: true },
      box: { heading: picnic.yaw, halfLength: picnic.halfSize, halfWidth: picnic.halfSize },
    };
    const onFoot = blanket ?? (walker && { ...walker, radius: WALKER_RADIUS, player: true });
    return { who: player.who, car: box, walker, body, onFoot };
  }

  /** A thing with a box as an obstacle for cars. */
  const inTheRoad = (box: Box, speed: number, wreck: boolean): Obstacle => ({
    ...{ x: box.x, z: box.z, radius: box.halfLength, speed, wreck, box },
  });

  /** Everybody as an obstacle for cars, in objects that are used again in every step. */
  const bodies: (Pose & { readonly radius: number; pace: number; crosses: boolean })[] = [];
  const dogBodies: { x: number; z: number; readonly radius: number }[] = [];
  function peopleInTheWay(): Obstacle[] {
    const walkers: Obstacle[] = people.map((person, i) => {
      const body = (bodies[i] ??= {
        ...{ x: 0, z: 0, heading: 0, radius: PERSON_RADIUS },
        ...{ pace: 0, crosses: false },
      });
      writePose(graph.walk, person, body);
      body.pace = pedestrianMoving(person) ? person.speed : 0;
      body.crosses = person.waited === 0 && graph.walk.edges[person.edge]?.crossing === true;
      return body;
    });
    // REQ-087: a car also waits for the place of a dog, whether its picture has loaded or not.
    let dogs = 0;
    for (const person of people) {
      if (person.dog === 0) continue;
      const body = (dogBodies[dogs++] ??= { x: 0, z: 0, radius: DOG_RADIUS });
      writeDogHome(graph.walk, person, body);
      walkers.push(body);
    }
    return walkers;
  }

  const laneBox = (car: TrafficCar, pose: Pose): CarBox & { speed: number; asks: boolean } => ({
    ...boxAt(car, pose),
    ...{ height: ALL_SHAPES[car.variant]?.height ?? 0, speed: car.speed, asks: !!car.asks },
  });

  const carBoxes = () => cars.map((car) => laneBox(car, poseOfCar(car)));

  /**
   * REQ-091: far away a car that only drives along its lane decides in every third step, for all three.
   * The cars take turns, so that no step has more work than the others.
   */
  function beatOf(car: TrafficCar, { x, z }: Pose, players: readonly CityPlayer[]): number {
    const isFar = (one: CityPlayer) => (x - one.x) ** 2 + (z - one.z) ** 2 > FAR_THINK * FAR_THINK;
    const far = players.every(isFar);
    const plain = !car.pass && car.shift === 0 && car.reserved === undefined;
    if (!far || !plain || (graph.lanes[car.lane] as Lane).junction) return 1;
    return (ticks + car.id) % FAR_BEAT === 0 ? FAR_BEAT : 0;
  }

  /** The traffic cars on their lanes, for chain hits. */
  function laneCars() {
    const boxes = carBoxes();
    return cars.map((car, i) => ({ car, box: boxes[i] as (typeof boxes)[number] }));
  }

  /**
   * REQ-088: the vehicle of a player hit this car or, without `crash`, only touches it. The police has
   * numbers below 0: its drivers do not yell. Returns where the car was hit, from -1 to 1.
   */
  function struck(
    id: number,
    box: Box,
    hit: Pick<Hit, "point" | "vx" | "vz">,
    crash: boolean,
    who: Who,
  ) {
    const [x, z] = hit.point;
    const { heading } = box;
    const along = (x - box.x) * Math.sin(heading) + (z - box.z) * Math.cos(heading);
    const hitAt = Math.max(-1, Math.min(1, along / box.halfLength));
    if (crash && id >= 0) aftermath.crash(id, fromBehind(heading, hit, hitAt), who);
    else aftermath.touch(id, who);
    return hitAt;
  }

  /** REQ-088: a hit car stays on its lane. After a crash its driver gets out. */
  function stopOnLane(car: TrafficCar, hitAt: number, crash: boolean) {
    Object.assign(car, { stalled: Math.max(car.stalled, STALL_SECONDS), speed: 0 });
    if (crash && !standing.has(car.id)) standing.set(car.id, hitAt);
  }

  /** The cars that stand on their lane for their driver; those whose driver is in again drive on. */
  function standingCars(): Standing[] {
    if (standing.size === 0) return [];
    const lanes = laneCars();
    return [...standing].flatMap(([id, hitAt]) => {
      const lane = lanes.find(({ car }) => car.id === id);
      if (!lane || aftermath.ready(id)) {
        standing.delete(id);
        return [];
      }
      Object.assign(lane.car, { stalled: Math.max(lane.car.stalled, START_SECONDS), speed: 0 });
      return [{ id, box: lane.box, hitAt }];
    });
  }

  /** One fixed step of the thrown cars; the cars they knock away leave the traffic. */
  function stepWrecks() {
    const knocked = pileup.step(pileup.wrecks.length > 0 ? laneCars() : []);
    if (knocked.length > 0) cars = cars.filter(({ id }) => !knocked.includes(id));
  }

  /** REQ-068: the drivers of the hit cars, and the hit cars that join the traffic again. */
  function stepAftermath(dt: number, around: Omit<Around, "railings">) {
    // REQ-098: a car waits while its driver gets out for the player.
    for (const car of cars)
      if (aftermath.isTaken(car.id)) Object.assign(car, { stalled: START_SECONDS, speed: 0 });
    const halted = standingCars();
    const places = [
      ...aftermath.taken,
      ...pileup.wrecks.map(({ body }) => body),
      ...halted.map(({ box }) => box),
      ...aftermath.drivers,
    ];
    const near = places.flatMap(({ x, z }) => options.fencesNear?.(x, z, DRIVER_FENCES) ?? []);
    const railings = places.length > 0 ? [...(options.railings?.() ?? []), ...new Set(near)] : [];
    const joined = aftermath.step(dt, pileup.wrecks, { ...around, railings }, halted);
    for (const { wreck, ...start } of joined) {
      const { id, variant, paint, body } = wreck;
      // Its own numbers, so that a crash does not change the other cars.
      const choose = createRng(id);
      const own = { id, variant, paint, ...start };
      const car = createCar(graph, own, (count) => choose.int(count), longWays.get(variant));
      car.shift = start.shift;
      pileup.remove(id);
      cars.push(car);
      record("driveOn", id, body.x, body.z);
    }
    const here = new Set([...cars, ...pileup.wrecks].map(({ id }) => id));
    aftermath.keep((id) => here.has(id));
  }

  /**
   * REQ-059: a shoved parked car slides at a traffic car. It throws it off its lane, as a thrown car
   * does in a chain hit (pileup.ts), or stops at it when the touch is soft or no more may be thrown.
   */
  function slideIntoTraffic(body: Body) {
    for (const { car, box } of laneCars()) {
      const own = bodyBox(body);
      const contact = boxContact(own, box);
      if (!contact) continue;
      const { nx, nz, depth } = contact;
      const point = touchPoint(own, box, contact);
      const [hitX, hitZ] = pointSpeed(body, ...point);
      body.x += nx * depth;
      body.z += nz * depth;
      const vx = body.vx - box.speed * Math.sin(box.heading);
      const vz = body.vz - box.speed * Math.cos(box.heading);
      const closing = -(vx * nx + vz * nz);
      if (closing <= 0) continue;
      const hit: Hit = { point, normal: [nx, nz], mass: body.mass, vx: hitX, vz: hitZ, body };
      if (closing >= SOFT_TOUCH && pileup.throwCar(car, box, hit)) {
        cars = cars.filter(({ id }) => id !== car.id);
        continue;
      }
      body.vx += closing * nx;
      body.vz += closing * nz;
    }
  }

  /** REQ-096: one step of the water and paint on people. */
  function stepMarks(dt: number) {
    for (const person of people)
      if (person.splash && !keepsMark(person.splash, dt)) person.splash = undefined;
    const step = (
      kind: keyof typeof marks,
      when: (id: number) => Parameters<typeof reacts>[2] | undefined,
    ) => {
      for (const [id, splash] of marks[kind]) {
        const now = when(id);
        if (now && keepsMark(splash, dt)) reacts(splash, dt, now);
        else marks[kind].delete(id);
      }
    };
    step("driver", (id) => {
      const driver = aftermath.driverOf(id);
      return driver && mayReact(driver);
    });
    step("guest", (id) => {
      const guest = guests.find((one) => one.id === id);
      return guest && (guest.pace > 0 ? "later" : "now");
    });
  }

  /** Thrown cars low enough to touch: obstacles for traffic, boxes and threats for people. */
  function lowWrecks() {
    return pileup.boxes().filter(({ low }) => low);
  }

  /** The wrecks that stop somebody: everybody drives over the flat ones (REQ-082). */
  const wrecksInWay = () => lowWrecks().filter(({ flat }) => !flat);

  function step(seconds: number, view: NpcView) {
    guests = view.guests ?? [];
    clock += seconds;
    if (clock >= SPAWN_PERIOD) {
      clock = 0;
      profile?.begin("spawn");
      populate(view);
      profile?.end("spawn");
    }
    const steps = Math.max(1, Math.ceil(seconds / MAX_STEP - 1e-9));
    const dt = seconds / steps;
    const { police = [], lying = [] } = view;
    const players = view.players.toSorted((a, b) => a.who.id - b.who.id);
    const inTraffic = players.map(asDriversSee);
    const own = players.flatMap((player) => {
      const box = vehicleBox(player);
      return box ? [{ ...box, who: player.who }] : [];
    });
    const walkers = players.flatMap(({ walker }) => walker ?? []);
    const picnics = players.flatMap(({ picnic }) => picnic ?? []);
    const solid = lying
      .filter(onRoad)
      .map((box) =>
        inTheRoad(box, box.sliding ? Math.hypot(box.sliding.vx, box.sliding.vz) : 0, true),
      );
    for (const { sliding } of lying) if (sliding) slideIntoTraffic(sliding);
    // People keep out of a fast thing at once and of a slow one in small steps, so it needs its speed.
    const around = lying
      .filter(({ x, z }) =>
        players.some((one) => (x - one.x) ** 2 + (z - one.z) ** 2 < personRing.despawn ** 2),
      )
      .map((box) => (box.sliding ? { ...box, vx: box.sliding.vx, vz: box.sliding.vz } : box));
    horns.watch(seconds, inTraffic);
    const onEvent = (event: PedestrianEvent) => {
      const person = people.find(({ id }) => id === event.id) as Pedestrian;
      const { x, z } = pedestrianPose(graph.walk, person);
      const { kind, id, by, who } = event;
      if (kind === "flee") lastShout = person.line = freshShout(person.line, lastShout);
      const line = kind === "flee" || kind === "splash" ? SHOUTS[person.line] : undefined;
      const recorded = record(kind, id, x, z, {
        ...(line && { line }),
        ...(by && { by }),
        ...(who && { who }),
      });
      if (line) options.onShout?.(recorded);
    };
    for (let k = 0; k < steps; k++) {
      time += dt;
      ticks += 1;
      flightClock += dt;
      while (flightClock >= FLIGHT_STEP - 1e-9) {
        flightClock -= FLIGHT_STEP;
        stepWrecks();
      }
      const inTheWay = [
        ...peopleInTheWay(),
        // REQ-090: the guests of the bus.
        ...guests.map(({ x, z, heading, pace }) => ({
          x,
          z,
          heading,
          pace,
          radius: PERSON_RADIUS,
        })),
      ];
      stepMarks(dt);
      // Only drivers and hit cars look at what is around: mostly there are none.
      const isCalm =
        pileup.wrecks.length === 0 && standing.size === 0 && aftermath.taken.length === 0;
      stepAftermath(dt, {
        boxes: isCalm
          ? []
          : [
              ...carBoxes(),
              ...own,
              ...police,
              ...walkers.map((walker) => ({ ...walker, ...WALKER_BOX })),
              ...lying.map((box) => ({
                ...{ ...box, speed: 0, vx: box.sliding?.vx, vz: box.sliding?.vz },
              })),
            ],
        people: inTheWay,
        players,
      });
      const wrecks = lowWrecks();
      const drivers = aftermath.drivers.map(({ x, z }) => ({ x, z, radius: DRIVER_RADIUS }));
      const obstacles = [
        ...inTheWay,
        ...drivers.map((driver): Obstacle => ({ ...driver, speed: 0, wreck: true })),
      ];
      for (const box of wrecks)
        if (!box.flat) obstacles.push(inTheRoad(box, Math.hypot(box.vx, box.vz), true));
      obstacles.push(...solid);
      for (const { onFoot, body } of inTraffic) {
        if (onFoot) obstacles.push(onFoot);
        if (body) obstacles.push(body);
      }
      for (const box of police) obstacles.push(inTheRoad(box, box.speed, false));
      profile?.begin("traffic");
      cars = stepTraffic(graph, cars, dt, {
        obstacles,
        trafficLightState: lights,
        pick,
        longWays,
        beat: (car, pose) => beatOf(car, pose, players),
        ...(options.wall && { wall: options.wall }),
        blockages,
      });
      const poses = cars.map(poseOfCar);
      horns.step(dt, cars, poses);
      profile?.end("traffic");
      cars.forEach((car, i) => {
        aftermath.follow(car.id, poses[i] as Pose, car.speed);
      });
      const now = new Set<number>();
      cars.forEach((car, i) => {
        if (!car.pass) return;
        now.add(car.id);
        if (passing.has(car.id)) return;
        const { x, z } = poses[i] as Pose;
        record("pass", car.id, x, z);
      });
      passing = now;
      profile?.begin("people");
      stepPedestrians(graph.walk, people, dt, {
        random: crowdRng.next,
        walkLight: options.walkLight,
        busy,
        insideFootprint: inside,
        closed,
        fenceBetween,
        laneRoom,
        cars: cars.map((car, i) => ({
          ...laneBox(car, poses[i] as Pose),
          ...boxForPeople(car, poses[i] as Pose),
        })),
        pushers: [...walkers.map((walker) => ({ ...walker, radius: PERSON_RADIUS })), ...drivers],
        boxes: [
          ...own,
          ...police,
          ...wrecks,
          ...around,
          ...guests.map(({ x, z }) => ({ x, z, ...GUEST_BOX })),
        ],
        threats: [...police, ...wrecks.map(threatOf)],
        playerCars: own,
        // Who has a picnic sits.
        walkers: players.flatMap(({ picnic, walker }) => (picnic ? [] : (walker ?? []))),
        players,
        picnics,
        crashes,
        onEvent,
      });
      profile?.end("people");
      crashes = [];
    }
    const canSee = view.canSee ?? (() => false);
    // REQ-098: who has lost their car goes home once nobody looks.
    aftermath.forgetTaken(({ id, x, z }) => {
      if (cars.some((car) => car.id === id) || pileup.wrecks.some((car) => car.id === id))
        return false;
      const away = awayFrom(players, { x, z });
      return away > personRing.despawn || (away > ROBBED_STAYS && !canSee(x, z));
    });
    // REQ-088: a driver who is in view or busy with the player needs the car.
    pileup.sweep(seconds, canSee, (id) => {
      const driver = aftermath.driverOf(id);
      return aftermath.busy(id, players) || (driver !== undefined && canSee(driver.x, driver.z));
    });
  }

  function states(): NpcStates {
    return {
      cars: cars.map((car) => {
        const { x, z, heading } = poseOfCar(car);
        const room = (graph.lanes[car.lane] as Lane).length - car.s;
        const { id, variant, state, speed, flash = 0 } = car;
        return { id, type: variant, state, x, z, heading, speed, room, flash };
      }),
      pedestrians: people.map((person) => {
        const { x, z, heading } = pedestrianPose(graph.walk, person);
        const state = pedestrianState(graph.walk, person);
        const shout = person.shouting > 0 ? (SHOUTS[person.line] ?? null) : null;
        const dog = person.dog > 0 && { dog: DOG_NAMES[person.dog] };
        return { id: person.id, state, x, z, heading, shout, ...dog };
      }),
      wrecks: pileup.wrecks.map((wreck) => {
        const { id, body, startX, startZ } = wreck;
        return {
          id,
          x: body.x,
          y: body.y,
          z: body.z,
          heading: bodyHeading(body),
          lift: bottomHeight(body, groundAt),
          peak: body.peak,
          thrown: Math.hypot(body.x - startX, body.z - startZ),
          speed: Math.hypot(body.vx, body.vy, body.vz),
          resting: body.resting,
          face: body.face,
          height: wreckHeight(wreck),
        };
      }),
      drivers: aftermath.drivers.map(({ id, stage, x, z, shouting, line }) => ({
        ...{ id, stage, x, z },
        shout: shouting > 0 ? (DRIVER_LINES[line] as string) : null,
      })),
    };
  }

  return {
    get cars(): readonly TrafficCar[] {
      return cars;
    },
    get pedestrians(): readonly Pedestrian[] {
      return people;
    },
    /** How far the random numbers of the cars and of the people are (tests/perf/recorded.spec.ts). */
    get random() {
      return { cars: rng.state, people: crowdRng.state };
    },
    /** REQ-090: the guests of the bus who are outside; they are none of the crowd. */
    get guests(): readonly Guest[] {
      return guests;
    },
    /**
     * REQ-090: a guest who has reached a path goes on as one of the crowd, on the same spot, with
     * their number, clothes and marks. `t` is the way (m) along the edge from its first end. False
     * while the crowd is too large for one more: they ask again. Nobody goes on along a closed path or
     * on the other side of a fence (CR-09).
     */
    adopt(guest: Guest, edge: number, t: number, forward: boolean): boolean {
      if (people.length >= wanted.people + MORE_ADOPTED || closed?.(edge, false)) return false;
      const { id, look, heading, phase } = guest;
      const { length } = graph.walk.edges[edge] as WalkEdge;
      const pace = ADOPTED.pace + (look % 6) / 10;
      const along = forward ? t : length - t;
      const person = createPedestrian(id, edge, along, forward, pace, ADOPTED.side, look);
      Object.assign(person, { heading, phase, splash: marks.guest.get(id) });
      // The way to their side of the path is a push, which fades out.
      const { x, z } = writePose(graph.walk, person, spot);
      if (fenceBetween?.(x, z, guest.x, guest.z, "standing", "fence")) return false;
      person.pushX = guest.x - x;
      person.pushZ = guest.z - z;
      people.push(person);
      marks.guest.delete(id);
      guests = guests.filter((one) => one.id !== id);
      return true;
    },
    step,
    carBoxes,
    states,
    /**
     * REQ-091: the most people and cars from now on. More come in small groups while it `grows`;
     * without that only as many as at the start. After a fall those leave whom nobody sees or needs;
     * `stays` names more who must not.
     */
    want({ people, cars }: CrowdLevel, grows: boolean, stays: ProtectTest = nobodyStays) {
      const [more, fewer] = [people + cars, wanted.people + wanted.cars];
      if (more !== fewer) shrinks = more < fewer;
      wanted = { people, cars, grows, stays };
    },
    /**
     * REQ-103: this type comes among the new cars from now on: its body is there. A long one takes
     * only the lanes `ways` (longWays.ts).
     */
    admit(variant: number, ways: ReadonlySet<number> = new Set()) {
      admitted.add(variant);
      longWays.set(variant, ways);
    },
    /**
     * For the tests: puts a car of this type on the place of a main street that is nearest to a point
     * and has room for it. Returns the number of the car; undefined without such a place.
     */
    send(variant: number, near: Pick<Pose, "x" | "z">): number | undefined {
      const boxes = cars.map(poseOfCar);
      const away = (one: Pick<Pose, "x" | "z">, slot: CarSlot) =>
        Math.hypot(one.x - slot.x, one.z - slot.z);
      const [slot] = carSlots.main
        .filter((one) => roomToStop(one) && boxes.every((box) => away(box, one) > SEND_ROOM))
        .filter((one) => fits(variant, one))
        .sort((a, b) => away(near, a) - away(near, b));
      if (!slot) return undefined;
      addCar(slot, variant, 0);
      return nextId - 1;
    },
    /** Simulated seconds since the start, as in the events. */
    get time(): number {
      return time;
    },
    /** REQ-088: this person stops, turns to the player and scolds them, or goes on with it. */
    scold(id: number) {
      const person = people.find((one) => one.id === id);
      if (person) startScold(person);
    },
    /** REQ-078: where a traffic car is and how it moves (m/s); undefined once it is off its lane. */
    carAt(id: number) {
      const car = cars.find((one) => one.id === id);
      return car && movingOf(car, poseOfCar(car));
    },
    /** REQ-068: the damage, the drivers and the damaged cars that drive again. */
    aftermath,
    /** REQ-088: true when one more car can be thrown now. Without room a hit car only stalls. */
    wreckRoom: pileup.wreckRoom,
    /**
     * REQ-088: calls `next` when a driver begins to say something. When it returns true, it speaks
     * the line itself, and the driver has no bubble and no shout of their own; they still wave. One
     * listener at a time; returns how to stop.
     */
    listen(next: (cue: DriverCue) => boolean): () => void {
      hear = next;
      return () => {
        if (hear === next) hear = undefined;
      };
    },
    /**
     * REQ-096, REQ-097: a balloon with water or paint (`colour`: sRGB hex) bursts near the ground at
     * (x, z). Everybody outside within `reach` m gets a mark and shakes it off or looks at it: people,
     * the drivers of hit cars and the guests of the bus. Nobody is hurt. Returns how many it hits.
     */
    splash(x: number, z: number, reach: number, load: Load, colour: number): number {
      const near = (at: { readonly x: number; readonly z: number }) =>
        Math.hypot(at.x - x, at.z - z) <= reach;
      const wet = people.filter((person) => near(writePose(graph.walk, person, spot)));
      for (const person of wet) person.splash = newSplash(load, colour, x, z);
      const others = [
        [marks.driver, aftermath.drivers.filter(near)],
        [marks.guest, guests.filter(near)],
      ] as const;
      for (const [list, hit] of others)
        for (const { id } of hit) list.set(id, newSplash(load, colour, x, z));
      return wet.length + others[0][1].length + others[1][1].length;
    },
    /** REQ-096: the mark on a driver or a guest; the one on a person is in `splash` of theirs. */
    splashOf: (kind: "driver" | "guest", id: number): Splash | undefined => marks[kind].get(id),
    /**
     * Where everybody outside is now: the people, the drivers of hit cars (REQ-068) and the guests
     * of the bus (REQ-090).
     */
    everybody(): { x: number; z: number }[] {
      const walking = people.map((one) => pedestrianPose(graph.walk, one));
      return [...walking, ...aftermath.drivers, ...guests].map(({ x, z }) => ({ x, z }));
    },
    /** The latest reactions (REQ-028), oldest first. */
    get events(): readonly NpcEvent[] {
      return events;
    },
    /**
     * REQ-086: the player honks at (x, z), `height` m above the ground: people near them look at them for
     * a moment. Traffic and police do not care. Returns how many look.
     */
    honk(x: number, z: number, height: number): number {
      let count = 0;
      for (const person of people)
        if (noticeHonk(graph.walk, person, x, z, height, time)) count += 1;
      return count;
    },
    /** A crash at (x, z): people near it stop and look at it in the next step (REQ-028). */
    alarm(x: number, z: number) {
      crashes.push({ x, z });
    },
    /**
     * Frees the player's car from NPC cars; a hit car stands still for a while. `point` is
     * where the hit car was touched, `normal` points from it to the player's car. In the air the
     * car passes over those that are lower (REQ-067).
     */
    collideCar<T extends MovingCar & Flying>(
      car: T,
      { length, width }: PlayerVehicle = redHatchback,
    ): NpcContact<T> {
      const lanes = laneCars().filter(({ box }) => !isOver(car, box));
      const wrecks = wrecksInWay().filter((box) => !isOver(car, box));
      const all = [...lanes.map(({ box }) => box), ...wrecks];
      const result = resolveCarAgainstBoxes(car, all, length / 2, width / 2);
      const hit = lanes[result.hit]?.car;
      const hitSpeed = hit?.speed ?? 0;
      const thrown = wrecks[result.hit - lanes.length];
      const wreck = pileup.wrecks.find(({ id }) => id === thrown?.id);
      const point = result.point ?? [result.car.x, result.car.z];
      if (hit) {
        hit.stalled = Math.max(hit.stalled, STALL_SECONDS);
        hit.speed = 0;
        horns.touch(hit.id);
      }
      const { impact, normal } = result;
      return { car: result.car, impact, hit, point, normal, hitSpeed, wreck };
    },
    /**
     * REQ-039: a crash throws the hit traffic car off its lane; it moves on at `speed` (its lane
     * speed before the crash) plus the push. Returns what the player's car gets, or undefined when
     * no wreck may be made (the car then only stalls, and its driver gets out: REQ-088). Without
     * `crash` it is only pressed away.
     */
    throwCar(car: TrafficCar, speed: number, hit: Hit, crash: boolean, who: Who) {
      const pose = poseOfCar(car);
      const hitAt = struck(car.id, laneBox(car, pose), hit, crash, who);
      const thrown = pileup.throwCar({ ...car, speed }, pose, hit, crash);
      if (thrown) cars = cars.filter((other) => other !== car);
      else stopOnLane(car, hitAt, crash);
      return thrown;
    },
    /**
     * REQ-088: something light (the bicycle) runs into a traffic car at `closing` m/s and does not
     * move it. From INCIDENT_SPEED its driver gets out, else the car only stops for a moment.
     */
    bump(car: TrafficCar, hit: Pick<Hit, "point" | "vx" | "vz">, closing: number, who: Who) {
      const crash = closing >= INCIDENT_SPEED;
      const box = laneBox(car, poseOfCar(car));
      stopOnLane(car, struck(car.id, box, hit, crash, who), crash);
    },
    /**
     * REQ-067: the cars that the player's car may come down on: the traffic and the wrecks, but not
     * the flat ones.
     */
    roofs(): Roof[] {
      const all = [
        ...carBoxes().map((box, i) => ({ ...box, id: (cars[i] as TrafficCar).id })),
        ...wrecksInWay(),
      ];
      return all.map(({ x, z, heading, halfLength, halfWidth, height, id }) => ({
        ...{ x, z, heading, halfLength, halfWidth, height },
        ...{ kind: "traffic", id },
      }));
    },
    /**
     * REQ-067: the player's car comes down on one of them at `closing` m/s. A traffic car leaves its
     * lane; without room for one more wreck it only stands still, and its driver gets out.
     */
    pressDown(id: number, point: Push["point"], closing: number, who: Who) {
      const lane = laneCars().find(({ car }) => car.id === id);
      const box = lane?.box ?? pileup.boxes().find((one) => one.id === id);
      if (!box) return;
      const crash = closing >= INCIDENT_SPEED;
      const hitAt = struck(id, box, { point, vx: 0, vz: 0 }, crash, who);
      const pressed = pileup.pressDown(id, lane, point, closing);
      if (pressed) cars = cars.filter((car) => car.id !== id);
      // Room is short only for a car that is no wreck yet, so it is on its lane.
      else stopOnLane((lane as NonNullable<typeof lane>).car, hitAt, crash);
    },
    /**
     * REQ-058, REQ-082: a tank rolls over every car that it touches: a traffic car leaves its lane.
     * Without room for one more wreck it stays there, and its driver gets out (REQ-088). Once the
     * driver of a wreck is out, the car is pressed down where the tank is over it. Returns the contact
     * with each car that the tank has not touched before.
     */
    crushCars(
      car: MovingCar & Flying,
      { length, width, mass }: PlayerVehicle,
      who: Who,
    ): CrushedCar[] {
      const hull = { ...car, halfLength: length / 2, halfWidth: width / 2 };
      const [aside, ahead] = wayOf(car);
      const [vx, vz] = [car.speed * aside, car.speed * ahead];
      const contactWith = (box: CarBox): Push | undefined => {
        const contact = isOver(car, box) ? undefined : boxContact(hull, box);
        if (!contact) return undefined;
        const { x, z } = nearestOnBox(box, car.x, car.z);
        return { point: [x, z], normal: [contact.nx, contact.nz], closing: Math.abs(car.speed) };
      };
      const crushed: CrushedCar[] = [];
      const crash = Math.abs(car.speed) >= INCIDENT_SPEED;
      for (const { car: hit, box } of laneCars()) {
        const push = contactWith(box);
        if (!push) continue;
        const hitAt = struck(hit.id, box, { ...push, vx, vz }, crash, who);
        if (pileup.throwCar(hit, box, { ...push, mass, vx, vz }))
          cars = cars.filter(({ id }) => id !== hit.id);
        else stopOnLane(hit, hitAt, crash);
      }
      for (const wreck of pileup.wrecks) {
        const height = wreckHeight(wreck);
        const box = { ...bodyBox(wreck.body), height };
        if (wreck.press) {
          const out = aftermath.drivers.some(({ id }) => id === wreck.id);
          if (out && !isOver(car, box)) pileup.press(wreck, wreck.press, car);
          continue;
        }
        const push = contactWith(box);
        if (!push || bottomHeight(wreck.body, groundAt) > CLEARS_CARS) continue;
        struck(wreck.id, box, { ...push, vx, vz }, crash, who);
        pileup.crush(wreck, push, [vx, vz]);
        crushed.push({ ...push, id: wreck.id });
      }
      return crushed;
    },
    /**
     * REQ-082: a police car that the tank touches: it stands on the road as a wreck, and crushCars
     * treats it as the others.
     */
    takePolice(pose: Pose & { readonly speed: number }) {
      policeTaken += 1;
      // Below 0, so that it is the number of no car of the traffic.
      const id = -policeTaken;
      const paint = paintOf(POLICE_VARIANT, id);
      pileup.take({ id, variant: POLICE_VARIANT, paint, speed: pose.speed }, pose);
    },
    /** REQ-039: pushes a thrown car the player's car touches (a crash when `crash` is true). */
    pushWreck(wreck: Wreck, hit: Hit, crash: boolean, who: Who) {
      struck(wreck.id, bodyBox(wreck.body), hit, crash, who);
      return pileup.push(wreck, hit, crash);
    },
    /** REQ-039: the footprint and velocity of each thrown car. */
    wreckBoxes() {
      return pileup.boxes();
    },
    /** REQ-039: the thrown cars. */
    get wrecks(): readonly Wreck[] {
      return pileup.wrecks;
    },
    /** Takes a car off the road at once. */
    removeCar(id: number) {
      cars = cars.filter((car) => car.id !== id);
    },
    /**
     * REQ-098: the cars less than `reach` m from a place (to their middle) that the player can take:
     * they stand, and a hit one still drives.
     */
    takeable(x: number, z: number, reach: number): TakeableCar[] {
      const near = (box: Box) => Math.hypot(box.x - x, box.z - z) < reach;
      const healthOf = (id: number) =>
        Math.max(1, Math.round(100 - (aftermath.damageOf(id)?.wear ?? 0)));
      const lanes = laneCars().filter(({ car, box }) => car.speed < TAKE_SPEED && near(box));
      const wrecks = pileup.wrecks.filter(({ id, body, press }) => {
        const damage = aftermath.damageOf(id);
        const whole = id >= 0 && !press && body.face === "wheels" && (!damage || drives(damage));
        return whole && body.resting && aftermath.waits(id) && near(bodyBox(body));
      });
      return [
        ...lanes.map(({ car, box }) => ({ ...car, box })),
        ...wrecks.map((wreck) => ({ ...wreck, box: bodyBox(wreck.body) })),
      ].map(({ id, variant, paint, box }) => ({ id, variant, paint, box, health: healthOf(id) }));
    },
    /**
     * REQ-098: the driver of this car gets out for this player, and the car waits. REQ-104: false when
     * another player takes it already.
     */
    rob: (id: number, box: Box, who: Who): boolean => aftermath.rob(id, box, who),
    /** REQ-098: this player went away: the driver looks after the car and drives on. */
    letGo(id: number, who: Who) {
      const out = aftermath.isOut(id);
      if (!aftermath.letGo(id, who)) return;
      if (out && cars.some((car) => car.id === id) && !standing.has(id)) standing.set(id, 0);
    },
    /** REQ-098: the car belongs to the player now. Its driver stays in the street. */
    takeCar(id: number) {
      cars = cars.filter((car) => car.id !== id);
      standing.delete(id);
      pileup.remove(id);
    },
  };
}

export type NpcSimulation = ReturnType<typeof createNpcSimulation>;
