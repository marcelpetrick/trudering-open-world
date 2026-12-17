// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Traffic and pedestrians around the player: spawning in a ring, stepping, and the contacts
 * with the player's car and the walker. No three.js here; index.ts draws the result.
 */
import { CAR_LENGTH, CAR_WIDTH } from "../car/spec";
import { CAR_SHAPES, PAINTS } from "./carShapes";
import {
  circleOutOfBox,
  nearestOnBox,
  resolveCarAgainstBoxes,
  type Box,
  type MovingCar,
} from "./collision";
import type { RoadGraph } from "./graph";
import {
  PERSON_RADIUS,
  createPedestrian,
  pedestrianPose,
  pedestrianState,
  stepPedestrians,
  type Pedestrian,
  type PedestrianEvent,
} from "./pedestrians";
import { createRng } from "./rng";
import { SHOUT_LINES } from "./shout";
import {
  CAR_RING,
  PEDESTRIAN_RING,
  chooseSlot,
  type Slot,
  createSlotGrid,
  laneSlots,
  slotsInRing,
  walkSlots,
  type Ring,
} from "./spawn";
import {
  carPose,
  createCar,
  lightsOff,
  stepTraffic,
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
  readonly carRing?: Ring;
  readonly pedestrianRing?: Ring;
  /** Called when a traffic car honks at the player (REQ-028), for the sound. */
  readonly onHonk?: (event: NpcEvent) => void;
  /** Called when a person jumps aside from the player's car and shouts (REQ-031). */
  readonly onShout?: (event: NpcEvent) => void;
}

/** A reaction of an NPC that has just started (REQ-028). */
export interface NpcEvent {
  readonly kind: "honk" | "pass" | PedestrianEvent["kind"];
  readonly id: number;
  /** Simulated seconds since the start. */
  readonly time: number;
  readonly x: number;
  readonly z: number;
}

/** The state of each NPC, for the test hook (REQ-028). */
export interface NpcStates {
  readonly cars: readonly {
    readonly id: number;
    readonly state: CarState;
    readonly x: number;
    readonly z: number;
    readonly heading: number;
    readonly speed: number;
    /** Metres left on the car's lane. */
    readonly room: number;
  }[];
  readonly pedestrians: readonly {
    readonly id: number;
    readonly state: ReturnType<typeof pedestrianState>;
    readonly x: number;
    readonly z: number;
    readonly heading: number;
    /** The line in the person's speech bubble, null without one (REQ-031). */
    readonly shout: string | null;
  }[];
}

export interface NpcView {
  /** The player: the walker or the car. */
  readonly x: number;
  readonly z: number;
  readonly walker?: { readonly x: number; readonly z: number } | undefined;
  readonly car?: MovingCar | undefined;
  /** The exposed picnic blanket (REQ-035), as a square in the ground plane. */
  readonly picnic?:
    | { readonly x: number; readonly z: number; readonly yaw: number; readonly halfSize: number }
    | undefined;
  /**
   * True where the camera sees a place. Nothing new appears there and nothing in view is
   * removed (REQ-026). Without it, every place counts as out of view.
   */
  readonly canSee?: ((x: number, z: number) => boolean) | undefined;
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
}

/** Longest simulation step in s; longer frames are split. */
const MAX_STEP = 1 / 30;
/** Seconds between spawn checks. */
const SPAWN_PERIOD = 0.25;
/** Spawn tries per check once the ring is filled. */
const TOP_UP_TRIES = 2;
/** A new car keeps this far from other cars, a new person from other people. */
const CAR_SPACING = 25;
const PERSON_SPACING = 3;
/** The walker as an obstacle for cars. */
const WALKER_RADIUS = 0.5;
/** Seconds an NPC car stands still after the player's car hit it. */
const STALL_SECONDS = 3;
/** The event list keeps this many of the latest events. */
const MAX_EVENTS = 64;

export function createNpcSimulation(graph: RoadGraph, options: NpcOptions = {}) {
  const rng = createRng(options.seed ?? 1);
  const pick = (count: number) => rng.int(count);
  const inside = options.insideFootprint ?? (() => false);
  const lights = options.trafficLightState ?? lightsOff;
  const carRing = options.carRing ?? CAR_RING;
  const personRing = options.pedestrianRing ?? PEDESTRIAN_RING;
  const carGrid = createSlotGrid(laneSlots(graph));
  const walkGrid = createSlotGrid(walkSlots(graph.walk));
  let cars: TrafficCar[] = [];
  let people: Pedestrian[] = [];
  let nextId = 1;
  let clock = SPAWN_PERIOD;
  let time = 0;
  const events: NpcEvent[] = [];
  /** Crashes reported since the last step. */
  let crashes: { x: number; z: number }[] = [];
  /** The cars that were passing after the last step. */
  let passing = new Set<number>();

  function record(kind: NpcEvent["kind"], id: number, x: number, z: number) {
    const event = { kind, id, time, x, z };
    events.push(event);
    if (events.length > MAX_EVENTS) events.shift();
    return event;
  }

  /** The ring slots where something may appear: out of view, unless the ring is empty. */
  function hidden(slots: Slot[], view: NpcView, empty: boolean) {
    const sees = view.canSee;
    return empty || !sees ? slots : slots.filter(({ x, z }) => !sees(x, z));
  }

  function spawnCar(view: NpcView, filling: boolean) {
    const ring = hidden(slotsInRing(carGrid, view.x, view.z, carRing), view, filling);
    const slot = chooseSlot(ring, view.x, view.z, pick);
    if (!slot) return;
    const crowded = cars.some((car) => {
      const pose = carPose(graph, car);
      return Math.hypot(pose.x - slot.x, pose.z - slot.z) < CAR_SPACING;
    });
    if (crowded) return;
    const lane = graph.lanes[slot.ref];
    const start = {
      id: nextId++,
      lane: slot.ref,
      s: slot.at,
      speed: 0.6 * (lane?.speed ?? 0),
      variant: rng.int(CAR_SHAPES.length),
      paint: PAINTS[rng.int(PAINTS.length)] ?? 0,
    };
    cars.push(createCar(graph, start, pick));
  }

  function spawnPerson(view: NpcView, filling: boolean) {
    const ring = slotsInRing(walkGrid, view.x, view.z, personRing);
    const slot = chooseSlot(hidden(ring, view, filling), view.x, view.z, pick);
    if (!slot) return;
    const forward = rng.next() < 0.5;
    const length = graph.walk.edges[slot.ref]?.length ?? 0;
    const person = createPedestrian(
      nextId++,
      slot.ref,
      forward ? slot.at : length - slot.at,
      forward,
      rng.range(1.1, 1.6),
      rng.range(0.35, 0.6),
      rng.int(2 ** 30),
    );
    const pose = pedestrianPose(graph.walk, person);
    if (inside(pose.x, pose.z)) return;
    const crowded = people.some((other) => {
      const there = pedestrianPose(graph.walk, other);
      return Math.hypot(there.x - pose.x, there.z - pose.z) < PERSON_SPACING;
    });
    if (!crowded) people.push(person);
  }

  function populate(view: NpcView) {
    const near = (x: number, z: number, ring: Ring) =>
      Math.hypot(x - view.x, z - view.z) <= ring.despawn || (view.canSee?.(x, z) ?? false);
    cars = cars.filter((car) => {
      const pose = carPose(graph, car);
      return near(pose.x, pose.z, carRing);
    });
    people = people.filter((person) => {
      const pose = pedestrianPose(graph.walk, person);
      return near(pose.x, pose.z, personRing);
    });
    // An empty ring (at the start or after a jump) fills at once, otherwise it tops up slowly.
    // A ring that is filled at once may put cars and people in view; a top-up may not.
    const carFill = cars.length === 0;
    const carTries = carFill ? 4 * carRing.target : TOP_UP_TRIES;
    for (let i = 0; i < carTries && cars.length < carRing.target; i++) spawnCar(view, carFill);
    const personFill = people.length === 0;
    const personTries = personFill ? 4 * personRing.target : TOP_UP_TRIES;
    for (let i = 0; i < personTries && people.length < personRing.target; i++) {
      spawnPerson(view, personFill);
    }
  }

  function carBoxes(): (Box & { speed: number })[] {
    return cars.map((car) => {
      const { x, z, heading } = carPose(graph, car);
      const shape = CAR_SHAPES[car.variant];
      return {
        x,
        z,
        heading,
        halfLength: (shape?.length ?? 0) / 2,
        halfWidth: (shape?.width ?? 0) / 2,
        speed: car.speed,
      };
    });
  }

  function step(seconds: number, view: NpcView) {
    clock += seconds;
    if (clock >= SPAWN_PERIOD) {
      clock = 0;
      populate(view);
    }
    const steps = Math.max(1, Math.ceil(seconds / MAX_STEP - 1e-9));
    const dt = seconds / steps;
    const playerBox = view.car && {
      ...view.car,
      halfLength: CAR_LENGTH / 2,
      halfWidth: CAR_WIDTH / 2,
    };
    const playerCar = view.car && {
      x: view.car.x,
      z: view.car.z,
      radius: CAR_LENGTH / 2,
      player: true,
      speed: view.car.speed,
      box: { heading: view.car.heading, halfLength: CAR_LENGTH / 2, halfWidth: CAR_WIDTH / 2 },
    };
    const picnic = view.picnic;
    const blanket = picnic && {
      x: picnic.x,
      z: picnic.z,
      radius: picnic.halfSize * Math.SQRT2,
      player: true,
      speed: 0,
      stopAtContact: true,
      box: { heading: picnic.yaw, halfLength: picnic.halfSize, halfWidth: picnic.halfSize },
    };
    const onHonk = (car: TrafficCar) => {
      const { x, z } = carPose(graph, car);
      const event = record("honk", car.id, x, z);
      options.onHonk?.(event);
    };
    const onEvent = (event: PedestrianEvent) => {
      const person = people.find(({ id }) => id === event.id) as Pedestrian;
      const { x, z } = pedestrianPose(graph.walk, person);
      const recorded = record(event.kind, event.id, x, z);
      if (event.kind === "flee") options.onShout?.(recorded);
    };
    for (let k = 0; k < steps; k++) {
      time += dt;
      const obstacles: Obstacle[] = people.map((person) => ({
        ...pedestrianPose(graph.walk, person),
        radius: PERSON_RADIUS,
      }));
      if (blanket) obstacles.push(blanket);
      else if (view.walker) obstacles.push({ ...view.walker, radius: WALKER_RADIUS, player: true });
      if (playerCar) obstacles.push(playerCar);
      cars = stepTraffic(graph, cars, dt, {
        obstacles,
        trafficLightState: lights,
        pick,
        onHonk,
      });
      const now = new Set<number>();
      for (const car of cars) {
        if (!car.pass) continue;
        now.add(car.id);
        if (passing.has(car.id)) continue;
        const { x, z } = carPose(graph, car);
        record("pass", car.id, x, z);
      }
      passing = now;
      stepPedestrians(graph.walk, people, dt, {
        random: rng.next,
        insideFootprint: inside,
        cars: cars.map((car) => ({ ...carPose(graph, car), speed: car.speed })),
        pushers: view.walker ? [{ ...view.walker, radius: PERSON_RADIUS }] : [],
        boxes: playerBox ? [playerBox] : [],
        playerCar: view.car,
        walker: picnic ? undefined : view.walker,
        picnic,
        crashes,
        onEvent,
      });
      crashes = [];
    }
  }

  function states(): NpcStates {
    return {
      cars: cars.map((car) => {
        const { x, z, heading } = carPose(graph, car);
        const room = (graph.lanes[car.lane]?.length ?? 0) - car.s;
        return { id: car.id, state: car.state, x, z, heading, speed: car.speed, room };
      }),
      pedestrians: people.map((person) => {
        const { x, z, heading } = pedestrianPose(graph.walk, person);
        const state = pedestrianState(graph.walk, person);
        const shout = person.shouting > 0 ? (SHOUT_LINES[person.line] ?? null) : null;
        return { id: person.id, state, x, z, heading, shout };
      }),
    };
  }

  return {
    get cars(): readonly TrafficCar[] {
      return cars;
    },
    get pedestrians(): readonly Pedestrian[] {
      return people;
    },
    step,
    carBoxes,
    states,
    /** The latest reactions (REQ-028), oldest first. */
    get events(): readonly NpcEvent[] {
      return events;
    },
    /** A crash at (x, z): people near it stop and look at it in the next step (REQ-028). */
    alarm(x: number, z: number) {
      crashes.push({ x, z });
    },
    /**
     * Frees the player's car from NPC cars; a hit car stands still for a while. `point` is
     * where the hit car was touched, `normal` points from it to the player's car.
     */
    collideCar<T extends MovingCar>(car: T): NpcContact<T> {
      const boxes = carBoxes();
      const result = resolveCarAgainstBoxes(car, boxes, CAR_LENGTH / 2, CAR_WIDTH / 2);
      const hit = cars[result.hit];
      const box = boxes[result.hit];
      let point: [number, number] = [result.car.x, result.car.z];
      if (hit && box) {
        hit.stalled = Math.max(hit.stalled, STALL_SECONDS);
        hit.speed = 0;
        const near = nearestOnBox(box, result.car.x, result.car.z);
        point = [near.x, near.z];
      }
      return { car: result.car, impact: result.impact, hit, point, normal: result.normal };
    },
    /** Takes a car off the road at once. */
    removeCar(id: number) {
      cars = cars.filter((car) => car.id !== id);
    },
    /** Pushes the walker (a circle) out of NPC cars. */
    blockWalker(x: number, z: number, radius: number): { x: number; z: number } {
      let position = { x, z };
      for (const box of carBoxes()) {
        position = circleOutOfBox(position.x, position.z, radius, box) ?? position;
      }
      return position;
    },
  };
}

export type NpcSimulation = ReturnType<typeof createNpcSimulation>;
