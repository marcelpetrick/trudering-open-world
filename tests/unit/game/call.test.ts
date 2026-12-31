// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-071: the called car drives up along the street, or appears on a free spot nearby.
import { describe, expect, it } from "vitest";
import {
  CALL,
  callProblem,
  createCarCaller,
  type Arrival,
  type CarCaller,
  type CallWorld,
} from "../../../src/game/call";
import { createCarCollisionGrid, hasRoom, isBlocked, withPosts } from "../../../src/car/collision";
import { redHatchback, tank } from "../../../src/car/spec";
import { distanceToCar, type CarPose } from "../../../src/game/mode";
import { SLICE } from "../../../src/game/parking";
import { STEP } from "../../../src/game/walker";
import { say } from "../../../src/text/language";
import type { Lane } from "../../../src/npc/graph";
import { boxContact } from "../../../src/cars/collision";
import { deckHeight, RAMP_SIZES, RAMP_WIDTH, rampObstacle } from "../../../src/street/ramps";
import { graphOf, lane, straight } from "../npc/fixtures";
import { flatParking, ticking, type FlatField } from "./flatParking";

interface Point {
  x: number;
  z: number;
}

const ring = (x0: number, z0: number, x1: number, z1: number) =>
  [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ] as [number, number][];

/** A straight street northwards along x = 0, from z = 0 to z = -400, and nothing else. */
function worldOf(changes: Partial<CallWorld> & FlatField = {}): CallWorld {
  return {
    spec: () => redHatchback,
    contains: () => true,
    bodies: () => [],
    seen: () => false,
    ...changes,
    parking: flatParking({ graph: straight(), ...changes }),
  };
}
/** Where the car stands when it is called. */
const HERE: CarPose = { x: 900, z: 900, heading: 1 };

const player = { x: 3, z: -200 };
const away = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const reach = (pose: CarPose, from: Point = player) => distanceToCar(from, pose, redHatchback);

/** Calls the car and searches on until there is an answer; the number of steps that took. */
function askFor(caller: CarCaller, from: Point = player) {
  let answer = caller.call(from, HERE);
  let steps = 0;
  for (; caller.searching; steps++) answer = caller.search();
  return { answer, steps };
}

/** The car that a call brings. */
function brought(caller: CarCaller, from: Point = player): Arrival {
  const { answer } = askFor(caller, from);
  if (!answer) throw new Error("no car came");
  return answer;
}

const boxAt = (x: number, z: number) => ({
  ...{ x, z, heading: 0, speed: 0 },
  ...{ halfLength: 0.3, halfWidth: 0.3 },
});

/** What the car does in one step: it searches or it drives, as in the game. */
const goOn = (caller: CarCaller, from: Point = player) =>
  caller.searching ? caller.search() : caller.step(from);

/** Calls and steps until the car has arrived; every pose on the way. */
function ride(world: CallWorld, from: Point = player) {
  const caller = createCarCaller(world);
  const first = brought(caller, from);
  const frames = [first];
  for (let step = 0; step <= CALL.seconds / STEP && caller.coming; step++) {
    const next = goOn(caller, from);
    if (next) frames.push(next);
  }
  return { caller, first, frames, last: frames.at(-1) as (typeof frames)[number] };
}

describe("why the car does not come", () => {
  const fine = {
    police: false,
    indoors: false,
    airborne: false,
    towing: false,
    wreck: false,
    coming: false,
    distance: CALL.near + 0.1,
  };

  it("comes when nothing is against it", () => {
    expect(callProblem(fine)).toBeUndefined();
  });

  it.each([
    ["police", { police: true }],
    ["indoors", { indoors: true }],
    ["air", { airborne: true }],
    ["towing", { towing: true }],
    ["wreck", { wreck: true }],
    ["coming", { coming: true }],
    ["near", { distance: CALL.near }],
  ] as const)("says %s", (problem, changes) => {
    expect(callProblem({ ...fine, ...changes })).toBe(problem);
    expect(say().call[problem].length).toBeGreaterThan(10);
  });
});

describe("the called car", () => {
  it("appears up the street, drives up by itself and stops within 4 m, in under 12 s", () => {
    const { caller, first, frames, last } = ride(worldOf());
    expect(first).toMatchObject({ speed: 0, arrived: false });
    expect(away(first.pose, player)).toBeGreaterThanOrEqual(CALL.from);
    expect(away(first.pose, player)).toBeLessThanOrEqual(CALL.to);
    expect(last.arrived).toBe(true);
    expect(last.speed).toBe(0);
    expect(reach(last.pose)).toBeLessThanOrEqual(CALL.stopWithin);
    expect(reach(last.pose)).toBeGreaterThanOrEqual(CALL.stopGap);
    expect(frames.length * STEP).toBeLessThan(CALL.seconds);
    expect(Math.max(...frames.map(({ speed }) => speed))).toBeGreaterThan(8);
    frames.slice(1).forEach(({ pose }, i) => {
      const before = (frames[i] as (typeof frames)[number]).pose;
      expect(pose.x).toBeCloseTo(0, 9);
      // Northwards all the way, never a jump.
      expect(pose.z).toBeLessThanOrEqual(before.z);
      expect(away(pose, before)).toBeLessThanOrEqual(CALL.top * STEP + 1e-9);
    });
    expect(caller.coming).toBe(false);
    expect(caller.step(player)).toBeUndefined();
  });

  it("stops short of a player who stands on the lane", () => {
    const on = { x: 0, z: -200 };
    const { last } = ride(worldOf(), on);
    expect(reach(last.pose, on)).toBeGreaterThanOrEqual(CALL.stopGap);
    expect(reach(last.pose, on)).toBeLessThanOrEqual(CALL.stopWithin);
    expect(last.pose.z).toBeGreaterThan(on.z);
  });

  it("appears where the camera does not look", () => {
    const { first } = ride(worldOf({ seen: (_x, z) => z > -168 }));
    expect(first.arrived).toBe(false);
    expect(first.pose.z).toBeLessThanOrEqual(-168);
    expect(away(first.pose, player)).toBeGreaterThanOrEqual(CALL.from);
  });

  it("comes round the corner along the straightest way", () => {
    // From the south and from the west into the street that leads east.
    const graph = graphOf([
      lane(
        [
          [0, 100],
          [0, 0],
        ],
        50,
        [2],
        { to: 0 },
      ),
      lane(
        [
          [-100, 0],
          [0, 0],
        ],
        50,
        [2],
        { to: 0 },
      ),
      lane(
        [
          [0, 0],
          [100, 0],
        ],
        50,
        [],
        { to: 0 },
      ),
    ]);
    const from = { x: 20, z: 3 };
    const { first } = ride(worldOf({ graph }), from);
    expect(first.pose.x).toBeLessThan(0);
    expect(first.pose.z).toBeCloseTo(0, 9);
    // The order of the two streets on the map does not matter.
    const [south, west, east] = graph.lanes as [Lane, Lane, Lane];
    const swapped = ride(worldOf({ graph: { ...graph, lanes: [west, south, east] } }), from);
    expect(swapped.first.pose).toEqual(first.pose);
    const corner = graphOf([
      lane(
        [
          [0, 100],
          [0, 0],
        ],
        50,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [0, 0],
          [100, 0],
        ],
        50,
        [],
        { to: 0 },
      ),
    ]);
    const round = ride(worldOf({ graph: corner }), from);
    expect(round.first.pose.x).toBeCloseTo(0, 9);
    expect(round.first.pose.z).toBeGreaterThan(5);
    expect(reach(round.last.pose, from)).toBeLessThanOrEqual(CALL.stopWithin);
  });

  it("appears on the nearest free spot when no street is near", () => {
    const from = { x: 60, z: -200 };
    const { first, frames } = ride(worldOf(), from);
    expect(first).toMatchObject({ speed: 0, arrived: true });
    expect(frames).toHaveLength(1);
    expect(reach(first.pose, from)).toBeGreaterThanOrEqual(CALL.stopGap);
    expect(reach(first.pose, from)).toBeLessThanOrEqual(CALL.stopWithin);
  });

  it("appears when every place up the street is in view", () => {
    const { first } = ride(worldOf({ seen: () => true }));
    expect(first.arrived).toBe(true);
    expect(reach(first.pose)).toBeLessThanOrEqual(CALL.stopWithin);
  });

  /** The angle between the car and the street that leads along `heading`, in degrees. */
  const bend = (pose: CarPose, heading: number) =>
    (Math.asin(Math.abs(Math.sin(pose.heading - heading))) * 180) / Math.PI;

  it("stands on its lane, also when it cannot drive up (CR-12)", () => {
    const { first, frames } = ride(worldOf({ seen: () => true }));
    expect(frames).toHaveLength(1);
    expect(first.pose.x).toBeCloseTo(0, 9);
    expect(bend(first.pose, 0)).toBeCloseTo(0, 6);
    expect(reach(first.pose)).toBeGreaterThanOrEqual(CALL.stopGap);
    expect(reach(first.pose)).toBeLessThanOrEqual(CALL.stopWithin);
  });

  it("stands along the street beside a taken lane, and across it only without room (CR-12)", () => {
    const eastward = graphOf([
      lane(
        [
          [0, 0],
          [400, 0],
        ],
        50,
        [],
        { to: 0 },
      ),
    ]);
    const from = { x: 200, z: 3 };
    const lorry = {
      ...{ x: 200, z: 0, heading: Math.PI / 2, speed: 0 },
      ...{ halfLength: 30, halfWidth: 1 },
    };
    // The nearest place lies across the street, a little farther there is one along it.
    const street = { graph: eastward, seen: () => true, bodies: () => [lorry, boxAt(200, 5.5)] };
    const along = ride(worldOf(street), from).last.pose;
    expect(bend(along, Math.PI / 2)).toBeCloseTo(0, 6);
    expect(reach(along, from)).toBeLessThanOrEqual(CALL.stopWithin);
    // Between two walls there is only room across.
    const walls = createCarCollisionGrid([ring(100, 1.2, 198.4, 30), ring(201.6, 1.2, 300, 30)]);
    const wide = { ...lorry, z: -20, halfWidth: 21 };
    const across = ride(worldOf({ ...street, bodies: () => [wide], grid: () => walls }), from);
    expect(bend(across.last.pose, Math.PI / 2)).toBeCloseTo(90, 6);
    expect(reach(across.last.pose, from)).toBeLessThanOrEqual(CALL.stopWithin);
  });

  it("does not stand on a place of the lane that was taken during the search", () => {
    // A gap in the street closes every way, so the search needs more than one step.
    const house = { inHouse: (_x: number, z: number) => Math.abs(z + 185) < 1 };
    let taken = false;
    const bodies = () => (taken ? [boxAt(0, -200)] : []);
    const world = worldOf({ ...house, bodies, now: ticking(0.5) });
    const caller = createCarCaller(world);
    expect(caller.call(player, HERE)).toBeUndefined();
    taken = true;
    let answer: ReturnType<CarCaller["search"]>;
    while (caller.searching) answer = caller.search();
    const { pose } = answer as Arrival;
    expect(reach(pose, boxAt(0, -200))).toBeGreaterThan(0.3);
    expect(reach(pose)).toBeLessThanOrEqual(CALL.stopWithin);
  });

  it("does not appear where another car already stands", () => {
    const { first } = ride(worldOf());
    const taken = ride(worldOf({ bodies: () => [boxAt(0, first.pose.z)] }));
    expect(taken.first.arrived).toBe(false);
    expect(taken.first.pose.z).not.toBeCloseTo(first.pose.z, 0);
  });

  it("appears beside a player far from every street", () => {
    const from = { x: 300, z: -200 };
    const { first } = ride(worldOf(), from);
    expect(first.arrived).toBe(true);
    expect(first.pose.heading).toBe(0);
    expect(reach(first.pose, from)).toBeLessThanOrEqual(CALL.stopWithin);
  });

  describe("in a narrow yard (A-70)", () => {
    /** Far from every street, so "along the street" is north and south. */
    const from = { x: 300, z: -200 };
    type Ring = ReturnType<typeof ring>;
    const walls = (rings: readonly Ring[]) => {
      const grid = createCarCollisionGrid(rings);
      return worldOf({ grid: () => grid });
    };
    /** A yard round the player with walls of 6 m, so nothing behind them is within 4 m. */
    const yard = (half: number, turn = 0, long = half) =>
      [-1, 1]
        .flatMap((side) => [
          ring(side * half, -long - 6, side * (half + 6), long + 6),
          ring(-half - 6, side * long, half + 6, side * (long + 6)),
        ])
        .map((wall) =>
          wall.map(([x, z]): [number, number] => [
            from.x + x * Math.cos(turn) + z * Math.sin(turn),
            from.z + z * Math.cos(turn) - x * Math.sin(turn),
          ]),
        );
    /** How far the car can drive straight on from here, up to 8 m. */
    const straightOn = (world: CallWorld, { x, z, heading }: CarPose, side: 1 | -1) => {
      for (let way = 0; way <= 8; way += 0.5) {
        const [dx, dz] = [side * way * Math.sin(heading), side * way * Math.cos(heading)];
        const car = { x: x + dx, z: z + dz, heading, speed: 0, steerAngle: 0 };
        if (!hasRoom(world.parking.world.grid(), car, redHatchback)) return way;
      }
      return 8;
    };

    it("stands where it can drive away, not in the nearest gap between two walls", () => {
      const world = walls([ring(298, -194.8, 302, -194), ring(298, -206, 302, -205.2)]);
      const { pose } = ride(world, from).last;
      expect(straightOn(world, pose, 1)).toBe(8);
      expect(reach(pose, from)).toBeLessThanOrEqual(CALL.stopWithin);
    });

    it("leaves a yard without a way out to the player, and stands before it", () => {
      const world = walls(yard(3.5));
      const { pose } = ride(world, from).last;
      expect(Math.max(Math.abs(pose.x - from.x), Math.abs(pose.z - from.z))).toBeGreaterThan(9.5);
      expect(away(pose, from)).toBeLessThan(15);
    });

    it.each([1, 2, 3, 4])("does not stand on a place that is taken after %i parts", (parts) => {
      const field = { now: ticking(0.1) };
      const search = (taken: () => boolean) => {
        const full = { ...boxAt(from.x, from.z), halfLength: 4, halfWidth: 4 };
        const caller = createCarCaller(
          worldOf({ ...field, bodies: () => (taken() ? [full] : []) }),
        );
        return brought(caller, from);
      };
      const free = search(() => false);
      expect(reach(free.pose, from)).toBeLessThanOrEqual(CALL.stopWithin);
      let asked = 0;
      const later = search(() => ++asked > parts);
      expect(reach(later.pose, from)).toBeGreaterThan(1);
      expect(Math.max(Math.abs(later.pose.x - 300), Math.abs(later.pose.z + 200))).toBeGreaterThan(
        4,
      );
    });

    it("does not bring the tank onto posts, only over them", () => {
      const posts = Array.from({ length: 80 * 80 }, (_, i) => ({
        ...{ x: from.x - 40 + (i % 80), z: from.z - 40 + Math.floor(i / 80), radius: 0.1 },
      }));
      const grid = withPosts(createCarCollisionGrid([]), posts);
      const { pose } = ride(worldOf({ grid: () => grid, spec: () => tank }), from).last;
      expect(isBlocked(grid, { ...pose, speed: 0, steerAngle: 0 }, tank, () => false)).toBe(false);
      expect(Math.max(Math.abs(pose.x - from.x), Math.abs(pose.z - from.z))).toBeGreaterThan(41);
      const across = withPosts(createCarCollisionGrid([]), [{ x: 0, z: -180, radius: 0.1 }]);
      const drive = ride(worldOf({ grid: () => across, spec: () => tank }));
      expect(drive.first.arrived).toBe(false);
      expect(drive.first.pose.z).toBeGreaterThan(-180);
    });
  });

  it("never comes into the high part of a ramp (REQ-067)", () => {
    const ramp = { x: 300, z: -200, heading: 0.4, ...RAMP_SIZES[0] };
    const { ring: outline, passing } = rampObstacle(ramp);
    const grid = createCarCollisionGrid([outline], [], 12, "fence", passing);
    const [sin, cos] = [Math.sin(ramp.heading), Math.cos(ramp.heading)];
    const along = (metres: number) => ({ x: ramp.x + metres * sin, z: ramp.z + metres * cos });
    // From here on the deck is higher than a kerb.
    const from = 2.03;
    expect(deckHeight(ramp, from)).toBeCloseTo(0.13, 2);
    const high = {
      ...{ ...along((from + ramp.length) / 2), heading: ramp.heading },
      ...{ halfLength: (ramp.length - from) / 2, halfWidth: RAMP_WIDTH / 2 },
    };
    for (const spec of [redHatchback, tank]) {
      const wrong: string[] = [];
      for (let turn = 0; turn < 16; turn++)
        for (const far of [3, 5, 7]) {
          const angle = (turn * Math.PI) / 8;
          const middle = along(ramp.length / 2);
          const beside = {
            x: middle.x + far * Math.sin(angle),
            z: middle.z + far * Math.cos(angle),
          };
          const { pose } = ride(worldOf({ grid: () => grid, spec: () => spec }), beside).first;
          const body = { ...pose, halfLength: spec.length / 2, halfWidth: spec.width / 2 };
          if ((boxContact(body, high)?.depth ?? 0) > 1e-6) wrong.push(`${turn} ${far}`);
        }
      expect(wrong).toEqual([]);
    }
  });

  it("does not drive through a wall across the street", () => {
    const grid = createCarCollisionGrid([ring(-5, -181, 5, -180)]);
    const { first } = ride(worldOf({ grid: () => grid }));
    expect(first.arrived).toBe(true);
    expect(first.pose.z).toBeLessThan(-181);
  });

  it("never comes into a house", () => {
    const inHouse = (x: number) => x < 2;
    const { first } = ride(worldOf({ inHouse }));
    expect(first.pose.x - redHatchback.length / 2).toBeGreaterThan(-1);
    expect(first.arrived).toBe(true);
  });

  it("stays inside the area when the player stands at its edge", () => {
    // The edge lies a little south of the player.
    const circles = [[0, -1000, 806]] as const;
    const contains = (x: number, z: number) => Math.hypot(x, z + 1000) <= 806;
    const { first } = ride(worldOf({ contains, circles }));
    expect(first.arrived).toBe(true);
    // The edge throws a vehicle back from 5 m on.
    expect(first.pose.z + redHatchback.length / 2).toBeLessThan(-199);
    expect(reach(first.pose)).toBeLessThan(6);
  });

  it("never comes onto another car or a person", () => {
    const bodies = () => [boxAt(0, -200), boxAt(1, -198)];
    const { first } = ride(worldOf({ bodies, seen: () => true }));
    for (const body of bodies()) expect(reach(first.pose, body)).toBeGreaterThan(0.3);
  });

  it("stays where it is when the whole map is full", () => {
    const caller = createCarCaller(worldOf({ inHouse: () => true }));
    expect(askFor(caller).answer).toEqual({ pose: HERE, speed: 0, arrived: true });
    expect(caller.coming).toBe(false);
  });

  it("waits behind somebody in the way and drives on", () => {
    let blocked = false;
    const caller = createCarCaller(worldOf({ bodies: () => (blocked ? [boxAt(0, -185)] : []) }));
    // Nobody is there when it is called.
    caller.call(player, HERE);
    blocked = true;
    let last;
    for (let step = 0; step < 300; step++) last = caller.step(player);
    expect(last).toMatchObject({ speed: 0, arrived: false });
    expect(last?.pose.z).toBeGreaterThan(-185 + redHatchback.length / 2);
    blocked = false;
    for (let step = 0; step < 300 && caller.coming; step++) last = caller.step(player);
    expect(last?.arrived).toBe(true);
  });

  it("appears on a free spot when it does not arrive in 12 s", () => {
    let blocked = false;
    const caller = createCarCaller(worldOf({ bodies: () => (blocked ? [boxAt(0, -185)] : []) }));
    caller.call(player, HERE);
    blocked = true;
    let last;
    let steps = 0;
    for (; caller.coming; steps++) last = goOn(caller) ?? last;
    // The search starts in the picture after the last step of the drive.
    expect(steps).toBe(CALL.seconds / STEP + 1);
    expect(last).toMatchObject({ speed: 0, arrived: true });
    expect(reach(last?.pose as CarPose)).toBeLessThanOrEqual(CALL.stopWithin);
  });

  it("stays where it is after 12 s when nothing is free any more", () => {
    let full = false;
    const world = worldOf({ inHouse: () => full, bodies: () => (full ? [boxAt(0, -185)] : []) });
    const caller = createCarCaller(world);
    const first = brought(caller);
    full = true;
    let last = first;
    while (caller.coming) last = goOn(caller) ?? last;
    expect(last).toMatchObject({ speed: 0, arrived: true });
    // Held up before the person, far from the player, and nowhere else to go.
    expect(last.pose.z).toBeGreaterThan(-185);
    expect(last.pose.z).toBeLessThan(first.pose.z);
  });

  it("stops where it is when the player walks into its way close by", () => {
    let walker: Point = player;
    const caller = createCarCaller(worldOf({ bodies: () => [boxAt(walker.x, walker.z)] }));
    const first = brought(caller, walker);
    // Half way up the street.
    walker = { x: 0, z: (first.pose.z + player.z) / 2 };
    let last;
    for (let step = 0; step < 600 && caller.coming; step++) last = caller.step(walker);
    expect(last?.arrived).toBe(true);
    expect(reach(last?.pose as CarPose, walker)).toBeLessThanOrEqual(CALL.stopWithin);
  });

  it("can be sent away again", () => {
    const caller = createCarCaller(worldOf());
    caller.call(player, HERE);
    expect(caller.coming).toBe(true);
    caller.cancel();
    expect(caller.coming).toBe(false);
    expect(caller.step(player)).toBeUndefined();
  });

  describe("in small parts (REQ-073)", () => {
    /** Ten tries last as long as a search may work in one picture; each tests at most ten points. */
    const now = ticking(SLICE / 10);
    const MOST = 10 * 10;

    /** Counts the tests of a place by the houses, in each go of `work`. */
    function counted({ inHouse, ...changes }: Partial<CallWorld> & FlatField = {}) {
      let tests = 0;
      const full = inHouse ?? (() => false);
      const world = worldOf({ now, inHouse: (x, z) => (tests++, full(x, z)), ...changes });
      const inOneGo = <T>(work: () => T): { tests: number; result: T } => {
        tests = 0;
        const result = work();
        return { tests, result };
      };
      return { world, inOneGo };
    }

    it("tries a limited number of places in one picture", () => {
      const { world, inOneGo } = counted({ inHouse: () => true });
      const caller = createCarCaller(world);
      const goes = [inOneGo(() => caller.call(player, HERE))];
      while (caller.searching) {
        expect(goes.at(-1)?.result).toBeUndefined();
        expect(caller.coming).toBe(true);
        // The car does not drive while there is no way for it.
        expect(caller.step(player)).toBeUndefined();
        goes.push(inOneGo(() => caller.search()));
      }
      expect(goes.at(-1)?.result).toMatchObject({ pose: HERE, arrived: true });
      // Without a limit, all of these were tested in one go.
      expect(goes.reduce((sum, { tests }) => sum + tests, 0)).toBeGreaterThan(5_000);
      expect(Math.max(...goes.map(({ tests }) => tests))).toBeLessThanOrEqual(MOST);
      expect(caller.search()).toBeUndefined();
    });

    it("answers a usual call at once", () => {
      expect(askFor(createCarCaller(worldOf())).steps).toBe(0);
      expect(askFor(createCarCaller(worldOf({ seen: () => true }))).steps).toBe(0);
    });

    it("does the same for a car that has not arrived after 12 s; it waits meanwhile", () => {
      let full = false;
      const { world, inOneGo } = counted({
        inHouse: () => full,
        bodies: () => (full ? [boxAt(0, -185)] : []),
      });
      const caller = createCarCaller(world);
      brought(caller);
      full = true;
      const goes = [];
      while (!caller.searching) goes.push(inOneGo(() => caller.step(player)));
      expect(goes).toHaveLength(CALL.seconds / STEP);
      const { pose } = goes.at(-1)?.result as Arrival;
      expect(goes.at(-1)?.result).toEqual({ pose, speed: 0, arrived: false });
      // A slow picture has many steps, but only one part of the search.
      expect(inOneGo(() => caller.step(player))).toEqual({ tests: 0, result: undefined });
      const parts = [];
      while (caller.coming) parts.push(inOneGo(() => caller.search()));
      expect(Math.max(...[...goes, ...parts].map(({ tests }) => tests))).toBeLessThanOrEqual(MOST);
      expect(parts.length).toBeGreaterThan(10);
      expect(parts.pop()?.result).toEqual({ pose, speed: 0, arrived: true });
      expect(parts.every(({ result }) => result === undefined)).toBe(true);
    });

    it("finds each lane without a look through all of them", () => {
      const graph = straight();
      const [lane] = graph.lanes as [(typeof graph.lanes)[number]];
      // 500 more streets, all far away.
      const far = Array.from({ length: 500 }, (_, i) => ({
        ...lane,
        xs: lane.xs.map((x) => x + 1000 + 10 * i),
        next: [],
      }));
      const read = new Set<string | symbol>();
      const lanes = new Proxy([...graph.lanes, ...far], {
        get(target, key, receiver) {
          read.add(key);
          return Reflect.get(target, key, receiver) as unknown;
        },
      });
      const caller = createCarCaller(worldOf({ graph: { ...graph, lanes } }));
      expect(read.size).toBeGreaterThan(500);
      read.clear();
      expect(brought(caller).arrived).toBe(false);
      expect(read.size).toBeGreaterThan(0);
      expect(read.size).toBeLessThan(10);
    });

    it.each(["in view", "taken"])(
      "takes no way whose start is %s when the search goes on",
      (now) => {
        /** Calls the car; a gap in the street closes every way until the second step. */
        function start(changes: boolean) {
          let [closed, looked, hidden] = [true, 0, NaN];
          const caller = createCarCaller(
            worldOf({
              now: ticking(0.5),
              contains: (_x, z) => !closed || Math.abs(z + 190) > 1,
              seen: (_x, z) => {
                looked = z;
                return now === "in view" && z === hidden;
              },
              bodies: () => (now === "taken" && !closed && changes ? [boxAt(0, hidden)] : []),
            }),
          );
          expect(caller.call(player, HERE)).toBeUndefined();
          closed = false;
          const tried = looked;
          if (changes) hidden = tried;
          let answer;
          while (caller.searching) answer = caller.search();
          return { tried, z: (answer as Arrival).pose.z, arrived: (answer as Arrival).arrived };
        }
        const same = start(false);
        expect(same).toEqual({ tried: same.tried, z: same.tried, arrived: false });
        const other = start(true);
        expect(other.tried).toBe(same.tried);
        expect(other.arrived).toBe(false);
        expect(Math.abs(other.z - other.tried)).toBeGreaterThan(1);
      },
    );

    it("can be sent away while it is searched for", () => {
      const caller = createCarCaller(worldOf({ inHouse: () => true, now: ticking(0.5) }));
      expect(caller.call(player, HERE)).toBeUndefined();
      expect(caller.searching).toBe(true);
      caller.cancel();
      expect([caller.searching, caller.coming]).toEqual([false, false]);
      expect(caller.search()).toBeUndefined();
    });
  });
});
