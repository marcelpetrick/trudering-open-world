// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026, REQ-028, REQ-068: cars get around a blocked street: over the ground beside the lane, in
// turns with those who come towards them, by another street, or back where they came from.
import { describe, expect, it } from "vitest";
import { ALL_SHAPES } from "../../../src/cars/carShapes";
import { boxContact, boxGap, circleOutOfBox, type Box } from "../../../src/cars/collision";
import { createBlockages } from "../../../src/npc/blockage";
import type { RoadGraph } from "../../../src/npc/graph";
import {
  boxAt,
  boxForPeople,
  carPose,
  createCar,
  lightsOff,
  oppositeWidth,
  stepTraffic,
  type Obstacle,
  type TrafficCar,
  type TrafficInput,
} from "../../../src/npc/traffic";
import { graphOf, lane, straight } from "./fixtures";

const DT = 1 / 30;
const half = ALL_SHAPES[0].length / 2;
/** Open ground everywhere: nothing stops a car beside the street. */
const openGround = () => undefined;

const north = (x: number, from: number, to: number) => [[x, -from] as const, [x, -to] as const];
/** Lane 0 runs north (towards -z) at x = 1.5, lane 1 south beside it. */
const twoWay = (length = 300, width = 3): RoadGraph =>
  graphOf([
    lane(north(1.5, 0, length), 50, [], { to: 0 }),
    lane(north(1.5 - width, length, 0), 50, [], { to: 1 }),
  ]);

function input(change: Partial<TrafficInput> = {}): TrafficInput {
  return { obstacles: [], trafficLightState: lightsOff, pick: () => 0, ...change };
}

function car(graph: RoadGraph, id: number, laneIndex: number, s: number, speed = 0) {
  return createCar(graph, { id, lane: laneIndex, s, speed, variant: 0, paint: 0 }, () => 0);
}

/** A wreck `right` m to the right of lane 0, s metres along it, turned by `turn`. */
function wreck(s: number, right = 0, turn = 0): Obstacle {
  const box = { heading: Math.PI + turn, halfLength: 2.1, halfWidth: 0.9 };
  return { x: 1.5 + right, z: -s, radius: 2.1, speed: 0, wreck: true, box };
}

/** A police car that drives south on the other lane, at this z. */
const police = (z: number): Obstacle => ({
  ...{ x: -1.5, z, radius: 2.1, speed: 10 },
  box: { heading: 0, halfLength: 2.1, halfWidth: 0.9 },
});

/** Lane 0 leads north to a crossing; 1 goes straight over it to 3, and 2 turns right to 4. */
const crossingWithTwoWaysOn = () =>
  graphOf([
    lane(north(1.5, 0, 200), 50, [1, 2], { to: 0 }),
    lane(north(1.5, 200, 210), 50, [3], { j: 0 }),
    lane([[1.5, -200] as const, [11.5, -207] as const], 50, [4], { j: 0 }),
    lane(north(1.5, 210, 400), 50, [], { to: 1 }),
    lane([[11.5, -207] as const, [100, -230] as const], 50, [], { to: 2 }),
  ]);

const boxOf = ({ x, z, box }: Obstacle): Box => ({ x, z, ...(box as Omit<Box, "x" | "z">) });

/** Runs the cars; `shared` is true once one of them was in one place with another one or a thing. */
function run(graph: RoadGraph, cars: TrafficCar[], seconds: number, given: TrafficInput) {
  let live = cars;
  let shared = false;
  for (let step = 0; step < Math.round(seconds / DT); step++) {
    live = stepTraffic(graph, live, DT, given);
    const boxes = live.map((one) => boxAt(one, carPose(graph, one)));
    const things = given.obstacles.filter(({ box }) => box).map(boxOf);
    shared ||= boxes.some(
      (one, i) =>
        [...boxes.slice(i + 1), ...things].some((other) => boxContact(one, other)) ||
        given.obstacles.some(
          ({ x, z, radius, box }) => !box && circleOutOfBox(x, z, radius, one) !== undefined,
        ),
    );
  }
  return { live, shared };
}

describe("the lane that comes back", () => {
  it("is one beside the car, not one that ends farther on in line with it", () => {
    // Lane 1 comes towards lane 0 on nearly the same line, but ends 100 m before it.
    const graph = graphOf([
      lane(north(1.5, 0, 200), 50, [], { to: 0 }),
      lane(north(1.2, 400, 300), 50, [], { to: 1 }),
      lane(north(-1.5, 200, 0), 50, [], { to: 2 }),
    ]);
    expect(oppositeWidth(graph, 0, 90)).toBeCloseTo(3, 6);
    expect(oppositeWidth(twoWay(), 0, 90)).toBeCloseTo(3, 6);
  });

  it("is looked for at each place, not only where the first car asks", () => {
    // The other direction is 3 m away for 100 m, then the street is one-way.
    const graph = graphOf([
      lane(north(1.5, 0, 300), 50, [], { to: 0 }),
      lane(north(-1.5, 100, 0), 50, [], { to: 1 }),
    ]);
    expect([50, 200, 50].map((s) => oppositeWidth(graph, 0, s))).toEqual([3, undefined, 3]);
  });
});

describe("past the edge of the lane", () => {
  /** Where a car on a one-way street is after 40 s, which comes to these things from 30 m away. */
  function comes(obstacles: Obstacle[], change: Partial<TrafficInput> = {}) {
    const graph = graphOf([lane(north(1.5, 0, 300), 50, [], { to: 0 })]);
    const item = car(graph, 1, 0, 60, 5);
    let [left, right] = [0, 0];
    const given = input({ obstacles, ...change });
    let shared = false;
    let live = [item];
    for (let i = 0; i < 40 && live.length > 0; i++) {
      const next = run(graph, live, 1, given);
      live = next.live;
      shared ||= next.shared;
      left = Math.max(left, item.shift);
      right = Math.min(right, item.shift);
    }
    return { past: item.s > 110, left, right, shared };
  }

  it("a car goes round a wreck where the ground is known to be free", () => {
    const round = comes([wreck(90)], { wall: openGround });
    expect(round).toMatchObject({ past: true, shared: false });
    expect(Math.abs(round.left + round.right)).toBeGreaterThan(1.8);
    // Without word about the ground it stays on the road.
    expect(comes([wreck(90)])).toMatchObject({ past: false, left: 0, right: 0 });
  });

  it("takes several wrecks in a row as one thing", () => {
    const row = [wreck(90), wreck(96, 0.5, 0.4), wreck(102, -0.4, -0.3)];
    expect(comes(row, { wall: openGround })).toMatchObject({ past: true, shared: false });
  });

  it("takes the side without a house, a fence or a parked car, and stays where both have one", () => {
    /** A wall on these sides of the lane from 1.5 m on. */
    const walls = (...sides: number[]): Pick<TrafficInput, "wall"> => ({
      wall: (_, { x }) => (sides.some((side) => (x - 1.5) * side > 1.5) ? {} : undefined),
    });
    expect(comes([wreck(90)], walls(1))).toMatchObject({ past: true, right: 0 });
    expect(comes([wreck(90)], walls(-1))).toMatchObject({ past: true, left: 0 });
    expect(comes([wreck(90)], walls(1, -1))).toMatchObject({ past: false, left: 0, right: 0 });
  });

  it("gets away from a wreck that slid against its side, and never comes closer to it", () => {
    const graph = twoWay();
    // It has just come onto its lane.
    const item = { ...car(graph, 1, 0, 1), blocked: 6 };
    const thing = wreck(3.3, 1.2);
    const gap = () => boxGap(boxAt(item, carPose(graph, item)), boxOf(thing));
    const first = gap();
    let least = first;
    for (let i = 0; i < 20 / DT; i++) {
      run(graph, [item], DT, input({ obstacles: [thing], wall: openGround }));
      least = Math.min(least, gap());
    }
    expect([first < 0, least >= first - 0.01, item.s > 50, item.shift]).toEqual([
      true,
      true,
      true,
      0,
    ]);
  });

  it("never drives over somebody who stands there", () => {
    const crowd = (...at: number[]) =>
      at.map((x): Obstacle => ({ x, z: -91, radius: 0.3, heading: 0 }));
    const comesTo = (...at: number[]) => comes([wreck(90), ...crowd(...at)], { wall: openGround });
    expect(comesTo(3.5, -0.5, 5.5, -2.5)).toMatchObject({ past: false, shared: false });
    // One on each side: it goes round them too.
    expect(comesTo(3.5, -0.5)).toMatchObject({ past: true, shared: false });
  });

  it("does not touch the driver who stands beside the wreck", () => {
    const driver = (x: number, z: number): Obstacle => ({
      x,
      z,
      radius: 0.4,
      speed: 0,
      wreck: true,
    });
    for (const at of [driver(-0.1, -86), driver(3.4, -94), driver(-0.6, -90)])
      expect(comes([wreck(90), at], { wall: openGround })).toMatchObject({
        past: true,
        shared: false,
      });
  });

  it("keeps people out of the way on which it stops, while it creeps over the verge", () => {
    const graph = straight(300, 50);
    const slow = { width: 2, until: 120, slow: true as const, onward: true as const };
    const item = { ...car(graph, 1, 0, 100, 3), shift: 2 };
    const front = (change: Partial<TrafficCar>) => {
      const box = boxForPeople({ ...item, ...change }, { x: 2, z: -100, heading: Math.PI });
      expect(box.z + box.halfLength).toBeCloseTo(-100 + half, 9);
      return -box.z + box.halfLength - 100 - half;
    };
    // At 3 m/s it needs 1.8 m; at walking pace, and on the road, people know its outline only.
    const more = [front({ pass: slow }), front({ pass: slow, speed: 1 }), front({})];
    // After 3 s before people they leave it the next 1.5 m, or a busy pavement would never let it go.
    const stands = { pass: slow, speed: 0 };
    more.push(front({ ...stands, yielded: 3 }), front({ ...stands, yielded: 3.1 }));
    more.push(front({ speed: 0, yielded: 3.1 }));
    expect(more.map((metres) => +metres.toFixed(6))).toEqual([1.8, 0, 0, 0, 1.5, 0]);
  });

  it("stops for somebody behind a bend, where the car beside its lane comes near them", () => {
    // The lane goes north for 20 m and then east; the person stands to the left of it, behind the bend.
    const bend = graphOf([
      lane([[0, 0] as const, [0, -20] as const, [60, -20] as const], 30, [], { to: 0 }),
    ]);
    const pass = { width: -1.4, until: 40, slow: true as const, onward: true as const };
    const person: Obstacle = { x: 2, z: -20.5, radius: 0.3, heading: 0, pace: 0, crosses: false };
    const creeps = (...obstacles: Obstacle[]) => {
      const item = { ...car(bend, 1, 0, 8, 3), shift: -1.4, pass };
      const { shared } = run(bend, [item], 6, input({ obstacles, wall: openGround }));
      return [shared, item.s > 25];
    };
    expect([creeps(person), creeps()]).toEqual([
      [false, false],
      [false, true],
    ]);
  });

  it("measures how near it is to somebody on its own way, not along the lane", () => {
    // The lane turns right at 20 m. The person is far from the outline until the car is there.
    const bend = graphOf([
      lane([[0, 0] as const, [0, -20] as const, [60, -20] as const], 30, [], { to: 0 }),
    ]);
    const pass = { width: -1.4, until: 40, slow: true as const, onward: true as const };
    const item = { ...car(bend, 1, 0, 8, 3), shift: -1.4, pass };
    const person: Obstacle = { x: -0.5, z: -18.5, radius: 0.3, heading: 0, pace: 0 };
    const { shared } = run(bend, [item], 8, input({ obstacles: [person], wall: openGround }));
    // Its outline would reach them at 19.7 m.
    expect([item.s > 17.5, item.s < 19.7, shared]).toEqual([true, true, false]);
  });

  it("asks the walls again only after 5 s while it stands (REQ-073)", () => {
    const graph = graphOf([lane(north(1.5, 0, 300), 50, [], { to: 0 })]);
    const item = car(graph, 1, 0, 90 - 2.1 - half - 5);
    let asked = 0;
    let open = false;
    const wall = () => {
      asked += 1;
      return open ? undefined : {};
    };
    const wait = (seconds: number) => {
      asked = 0;
      run(graph, [item], seconds, input({ obstacles: [wreck(90)], wall }));
      return asked;
    };
    // It looks 38 times, at 16 ways each: 600 questions, had it no memory.
    wait(5);
    const often = wait(10);
    expect([often > 0, often < 100]).toEqual([true, true]);
    // The fence is gone: it sees that after 5 s at the latest.
    open = true;
    wait(5.5);
    expect(item.state).toBe("pass");
  });

  it("asks the walls little in one step, whoever looks, and still finds a way (REQ-073)", () => {
    // Two streets far from each other, each with a wreck and a car before it.
    const graph = graphOf([
      lane(north(1.5, 0, 300), 50, [], { to: 0 }),
      lane(north(501.5, 0, 300), 50, [], { to: 1 }),
    ]);
    const cars = [car(graph, 1, 0, 90 - 2.1 - half - 5), car(graph, 2, 1, 90 - 2.1 - half - 5)];
    const things = [wreck(90), { ...wreck(90), x: 501.5 }];
    let [asked, most, all, together] = [0, 0, 0, 0];
    const streets = new Set<boolean>();
    // Every way is free up to a wall right before its end. After 20 s that one is gone.
    const wall = (_: unknown, { x, z }: { x: number; z: number }) => {
      asked += 1;
      streets.add(x > 250);
      return all < 20 / DT && z < -95 ? {} : undefined;
    };
    for (; all < 40 / DT; all++) {
      asked = 0;
      streets.clear();
      run(graph, cars, DT, input({ obstacles: things, wall }));
      most = Math.max(most, asked);
      // Who already drives asks one question for its next metre. Only a search asks more.
      if (streets.size === 2 && !cars.some(({ pass }) => pass)) together += 1;
    }
    expect([most > 20, most < 160, cars.map(({ s }) => s > 110)]).toEqual([
      true,
      true,
      [true, true],
    ]);
    expect(together).toBe(0);
  });

  it("gives each car its turn to look, also behind many that find no way (REQ-073)", () => {
    // Eight streets are closed by walls, and the last one is free.
    const places = Array.from({ length: 9 }, (_, i) => 1.5 + 60 * i);
    const graph = graphOf(places.map((x, i) => lane(north(x, 0, 300), 50, [], { to: i % 2 })));
    const cars = places.map((_, i) => car(graph, i, i, 90 - 2.1 - half - 5));
    const obstacles = places.map((x) => ({ ...wreck(90), x }));
    const wall = (_: unknown, { x }: { x: number }) => (x < 450 ? {} : undefined);
    run(graph, cars, 20, input({ obstacles, wall }));
    expect(cars.map(({ s }) => s > 110)).toEqual([...Array<boolean>(8).fill(false), true]);
  });

  it("gives each car its turn far from the player too, where they decide in turns (REQ-073, REQ-091)", () => {
    // Four streets are closed, the last one is free, and each car decides in every third step only.
    const places = Array.from({ length: 5 }, (_, i) => 1.5 + 60 * i);
    const graph = graphOf(places.map((x, i) => lane(north(x, 0, 300), 50, [], { to: i % 2 })));
    const cars = places.map((_, i) => car(graph, i, i, 90 - 2.1 - half - 5));
    const obstacles = places.map((x) => ({ ...wreck(90), x }));
    const wall = (_: unknown, { x }: { x: number }) => (x < 220 ? {} : undefined);
    let step = 0;
    const beat = ({ id }: { id: number }) => ((step + id) % 3 === 0 ? 3 : 0);
    for (; step < 25 / DT; step++) run(graph, cars, DT, input({ obstacles, wall, beat }));
    expect(cars.map(({ s }) => s > 110)).toEqual([false, false, false, false, true]);
  });

  it("lets a new car wait from its first step when another one looks (REQ-073)", () => {
    const graph = graphOf([0, 1].map((i) => lane(north(1.5 + 60 * i, 0, 300), 50, [], { to: i })));
    const known = createBlockages(graph);
    const obstacles = [wreck(90), { ...wreck(90), x: 61.5 }];
    obstacles.forEach((thing) => known.know(thing));
    const cars = [0, 1].map((i) => car(graph, i, i, 90 - 2.1 - half - 5));
    const given = input({ obstacles, blockages: known, wall: () => undefined });
    run(graph, cars, DT, given);
    expect(cars.map(({ passedOver }) => passedOver)).toEqual([0, 1]);
    run(graph, cars, DT, given);
    expect(cars.map(({ passedOver }) => passedOver)).toEqual([0, 0]);
    run(graph, cars, 20, given);
    expect(cars.map(({ s }) => s > 110)).toEqual([true, true]);
  });

  it("does not ask about all ways again in each step while it rolls (REQ-073)", () => {
    const graph = graphOf([lane(north(1.5, 0, 300), 50, [], { to: 0 })]);
    const known = createBlockages(graph);
    known.know({ x: 1.5, z: -90 });
    const item = car(graph, 1, 0, 60, 5);
    let [asked, row, longest, all] = [0, 0, 0, 0];
    // Each way is free up to its end, so it costs many questions.
    const wall = (_: unknown, { z }: { z: number }) => {
      asked += 1;
      return z < -95 ? {} : undefined;
    };
    for (let i = 0; i < 10 / DT; i++) {
      asked = 0;
      run(graph, [item], DT, input({ obstacles: [wreck(90)], blockages: known, wall }));
      row = asked > 1 && item.speed > 0.1 && !item.pass ? row + 1 : 0;
      longest = Math.max(longest, row);
      all += asked;
    }
    // It asks about each way once, and not about all of them at each new place.
    expect([longest < 40, all < 8000]).toEqual([true, true]);
  });

  it("goes on with its ways in the next step, and still finds the last one (REQ-073)", () => {
    const graph = graphOf([lane(north(1.5, 0, 300), 50, [], { to: 0 })]);
    const known = createBlockages(graph);
    known.know({ x: 1.5, z: -90 });
    const item = car(graph, 1, 0, 60, 5);
    let [asked, most] = [0, 0];
    let seconds = 0;
    // For 6 s all ways are closed. Then only the widest ones to the left are free.
    const wall = (_: unknown, to: { x: number; z: number }) => {
      asked += 1;
      const isWide = to.x < -1.8 || Math.abs(to.z + 90) > 3;
      return seconds > 6 && isWide ? undefined : {};
    };
    for (let i = 0; i < 20 / DT; i++) {
      [asked, seconds] = [0, i * DT];
      run(graph, [item], DT, input({ obstacles: [wreck(90)], blockages: known, wall }));
      // A way that is free takes several questions, one that is not only the first one.
      if (!item.pass) most = Math.max(most, asked);
    }
    expect([most < 160, item.s > 110]).toEqual([true, true]);
  });

  it("waits until nobody stands in the way of its outline", () => {
    const { x, z } = { x: 3.7, z: -84.5 };
    const wall = (_: unknown, to: { x: number }) => (to.x < 1.4 ? {} : undefined);
    const stands: Obstacle = { x, z, radius: 0.3, heading: 0, pace: 0 };
    expect(comes([wreck(90)], { wall })).toMatchObject({ past: true, shared: false });
    expect(comes([wreck(90), stands], { wall }).shared).toBe(false);
  });

  it("goes round a car whose driver is out, also on a one-way street", () => {
    const graph = straight(300, 50);
    const stalled = { ...car(graph, 1, 0, 100), stalled: Infinity };
    const item = car(graph, 2, 0, 70, 5);
    const { shared } = run(graph, [stalled, item], 25, input({ wall: openGround }));
    expect([item.s > 115, item.shift, shared]).toEqual([true, 0, false]);
    expect(half).toBeGreaterThan(1.5);
  });
});

describe("in turns (REQ-028)", () => {
  const blockages = (graph: RoadGraph) => createBlockages(graph);
  /** Seconds until each of these cars has come past the wreck, at most 120. */
  function pastTimes(graph: RoadGraph, cars: TrafficCar[], given: TrafficInput) {
    const past = new Map<number, number>();
    let shared = false;
    let live = cars;
    for (let t = 0; t < 120 && past.size < cars.length; t += 0.5) {
      const next = run(graph, live, 0.5, given);
      live = next.live;
      shared ||= next.shared;
      for (const one of cars) {
        const { z } = carPose(graph, one);
        const isPast = one.lane === 0 ? z < -156 : z > -144;
        if (isPast && !past.has(one.id)) past.set(one.id, t);
      }
    }
    return { past, shared };
  }

  it("cars from both sides get past one wreck, and nobody waits for a minute", () => {
    const graph = twoWay();
    const known = blockages(graph);
    const obstacles = [wreck(150)];
    const from = (id: number, on: number, ss: number[]) =>
      ss.map((s, i) => car(graph, id + i, on, s, 10));
    const cars = [...from(1, 0, [110, 95, 80, 65]), ...from(5, 1, [110, 95, 80, 65])];
    const given = input({ obstacles, blockages: known, wall: openGround });
    const { past, shared } = pastTimes(graph, cars, given);
    expect(shared).toBe(false);
    expect(past.size).toBe(8);
    expect(Math.max(...past.values())).toBeLessThan(60);
  });

  it("whoever has stood longer goes first, also when the other one asks", () => {
    const graph = twoWay();
    const known = blockages(graph);
    known.know({ x: 1.5, z: -150 });
    const first = (mine: number, theirs: number) => {
      // Each stands before the wreck, a place of its own on each side of it.
      const item = { ...car(graph, 1, 0, 150 - 2.1 - half - 5), yields: mine, blocked: 1 };
      const other = { ...car(graph, 2, 1, 300 - 150 - 2.1 - half - 20), yields: theirs };
      // A house on the right: the only way is over the other lane.
      const wall = (_: unknown, { x }: { x: number }) => (x > 1.6 ? {} : undefined);
      run(graph, [item, other], DT, input({ obstacles: [wreck(150)], blockages: known, wall }));
      return item.state;
    };
    expect([first(10, 5), first(5, 10)]).toEqual(["pass", "wait"]);
  });

  it("closes the street after 20 s also when people walk by in between", () => {
    const graph = twoWay();
    const known = blockages(graph);
    const item = car(graph, 1, 0, 150 - 2.1 - half - 5);
    // People stand on the only way round it, a house on the other side.
    const stand = [-0.5, -2.5, -4.5].map((x): Obstacle => ({
      x,
      z: -151,
      radius: 0.3,
      heading: 0,
    }));
    const wall = (_: unknown, { x }: { x: number }) => (x > 1.6 ? {} : undefined);
    const wait = (seconds: number, ...others: Obstacle[]) =>
      run(
        graph,
        [item],
        seconds,
        input({ obstacles: [wreck(150), ...stand, ...others], blockages: known, wall }),
      );
    // Every few seconds somebody goes past right before the car.
    const walks: Obstacle = { x: 1.5, z: -(item.s + half + 2.5), radius: 0.3, heading: 0 };
    for (let i = 0; i < 3; i++) {
      wait(6);
      expect(known.isShut(0)).toBe(false);
      wait(1, walks);
    }
    expect([item.blocked > 15, item.pass]).toEqual([true, undefined]);
    wait(4);
    expect(known.isShut(0)).toBe(true);
  });

  it("one that only just arrives lets those go first who have waited", () => {
    const graph = twoWay();
    const known = blockages(graph);
    known.know({ x: 1.5, z: -150 });
    const arrives = (theirs: number) => {
      const item = car(graph, 1, 0, 150 - 2.1 - half - 9, 1.5);
      const other = { ...car(graph, 2, 1, 300 - 150 - 2.1 - half - 20), yields: theirs };
      const wall = (_: unknown, { x }: { x: number }) => (x > 1.6 ? {} : undefined);
      run(graph, [item, other], DT, input({ obstacles: [wreck(150)], blockages: known, wall }));
      return item.pass !== undefined;
    };
    expect([arrives(0), arrives(10)]).toEqual([true, false]);
  });

  it("needs no turn where there is room on the right of its own lane", () => {
    const graph = twoWay();
    const item = { ...car(graph, 1, 0, 150 - 2.1 - half - 5), yields: 5, blocked: 9 };
    const other = { ...car(graph, 2, 1, 300 - 150 - 2.1 - half - 20), yields: 10 };
    run(graph, [item, other], DT, input({ obstacles: [wreck(150, -1.8)] }));
    expect([item.state, Math.sign(item.pass?.width ?? 0)]).toEqual(["pass", -1]);
  });

  it("claims the junctions on its way, but only up to a street where it can stand", () => {
    const claims = (between: number, seconds: number) => {
      const [first, second] = [210, 210 + between];
      const graph = graphOf([
        lane(north(1.5, 0, 200), 50, [1], { to: 0 }),
        lane(north(1.5, 200, first), 50, [2], { j: 0 }),
        lane(north(1.5, first, second), 50, [3], { to: 1 }),
        lane(north(1.5, second, second + 10), 50, [4], { j: 1 }),
        lane(north(1.5, second + 10, 400), 50, [], { to: 2 }),
      ]);
      const item = car(graph, 1, 0, 198 - 2.1 - half - 5);
      item.blocked = 9;
      // Wrecks from the first line to beyond the second one.
      const ats = Array.from({ length: 1 + Math.ceil((second - 198) / 4) }, (_, i) => 198 + 4 * i);
      const obstacles = ats.map((s) => wreck(s));
      run(graph, [item], seconds, input({ obstacles, wall: openGround }));
      return [item.lane, item.state, item.reserved];
    };
    // It looks again on its way, and still holds the first one before it drives into it.
    expect([claims(20, DT), claims(20, 1), claims(4, DT), claims(4, 1)]).toEqual([
      [0, "pass", 0],
      [0, "pass", 0],
      [0, "pass", 0],
      [0, "pass", 0],
    ]);
  });

  it("goes round a car that has broken down behind the second line of a junction", () => {
    const graph = graphOf([
      lane(north(1.5, 0, 200), 50, [1], { to: 0 }),
      lane(north(1.5, 200, 204), 50, [2], { j: 0 }),
      lane(north(1.5, 204, 209), 50, [3], { to: 1 }),
      lane(north(1.5, 209, 221), 50, [4], { j: 1 }),
      lane(north(1.5, 221, 400), 50, [], { to: 2 }),
      // It stands across, on the way from the west to the east.
      lane([[-6, -215] as const, [9, -215] as const], 50, [], { j: 1 }),
    ]);
    const stalled = { ...car(graph, 1, 5, 7.5), stalled: Infinity };
    const item = car(graph, 2, 0, 170, 5);
    const { shared } = run(graph, [stalled, item], 40, input({ wall: openGround }));
    expect([item.lane, shared]).toEqual([4, false]);
  });

  it("does not stop who drives on ahead of it, also round a corner", () => {
    // Lane 0 comes from the west, turns left to the north and goes on as lane 2.
    const graph = graphOf([
      lane([[-100, 0] as const, [0, 0] as const], 50, [1], { to: 0 }),
      lane([[0, 0] as const, [4, -1] as const, [6, -6] as const], 50, [2], { j: 0 }),
      lane(north(6, 6, 200), 50, [], { to: 1 }),
    ]);
    const pass = { width: 1.4, until: 112, onward: true as const, slow: true as const };
    const item = { ...car(graph, 1, 0, 99), pass, shift: 1.4 };
    // Its way ends 15 m along lane 2, ahead of this one.
    const ahead = car(graph, 2, 2, 6);
    run(graph, [item, ahead], 3, input());
    expect(ahead.s).toBeGreaterThan(10);
  });

  it("one that asks holds the lane of those who come, but who cannot stop goes on", () => {
    const graph = twoWay();
    const ask = (gap: number, speed: number) => {
      const item = car(graph, 1, 0, 120);
      const thing = wreck(150);
      const asksWay = { width: 2.2, until: 160, onward: true as const };
      Object.assign(item, { asksWay, blocked: 5, s: 150 - 2.1 - half - 5 });
      // The end of its way: 12 m and half a car behind the place where it comes back.
      const end = 160 + half + 12;
      const other = car(graph, 2, 1, 300 - end - 1 - gap - half, speed);
      run(graph, [item, other], DT, input({ obstacles: [thing] }));
      return other.speed < speed;
    };
    expect([ask(10, 5), ask(3, 5)]).toEqual([true, false]);
  });

  it("goes past a known thing at once, and stands 3 s before one that nobody knows", () => {
    const graph = twoWay();
    const at = (known: boolean) => {
      const things = blockages(graph);
      if (known) things.know({ x: 1.5, z: -150 });
      const item = car(graph, 1, 0, 150 - 2.1 - half - 10, 3);
      const given = input({ obstacles: [wreck(150)], blockages: things, wall: openGround });
      run(graph, [item], DT, given);
      return item.state === "pass";
    };
    expect([at(true), at(false)]).toEqual([true, false]);
  });
});

describe("where nobody gets through (REQ-028)", () => {
  // Lane 0 leads north to a crossing: 1 straight on, 2 to the right. A wreck closes lane 1.
  const fork = () =>
    graphOf([
      lane(north(1.5, 0, 200), 50, [1, 2], { to: 0 }),
      lane(north(1.5, 200, 400), 50, [], { to: 1 }),
      lane([[1.5, -200] as const, [100, -230] as const], 50, [], { to: 2 }),
    ]);

  it("takes another street before a closed one", () => {
    const graph = fork();
    const known = createBlockages(graph);
    known.know({ x: 1.5, z: -300 });
    const item = car(graph, 1, 0, 130, 8);
    expect(item.route).toEqual([1]);
    const pick = () => 0;
    const obstacles = [wreck(300)];
    run(graph, [item], DT, input({ obstacles, blockages: known, pick }));
    expect(item.route).toEqual([1]);
    known.close({ x: 1.5, z: -300 }, 1, 100);
    run(graph, [item], DT, input({ obstacles, blockages: known, pick }));
    expect(item.route).toEqual([2]);
  });

  it("waits at the last junction for no light, and gives the junction free for its new way", () => {
    // Before the crossing, which it has claimed on its way to the closed street.
    const graph = crossingWithTwoWaysOn();
    const known = createBlockages(graph);
    known.know({ x: 1.5, z: -300 });
    known.close({ x: 1.5, z: -300 }, 3, 90);
    const goes = (speed: number, on: number) => {
      const item = { ...car(graph, 1, on, on === 0 ? 190 : 4, speed), reserved: 0 };
      expect(item.route.at(-1)).toBe(3);
      run(graph, [item], DT, input({ obstacles: [wreck(300)], blockages: known }));
      return item.route;
    };
    // One that stands there takes the other way; one that crosses already, or cannot stop, goes on.
    expect([goes(0, 0), goes(10, 0), goes(0, 1)]).toEqual([[2, 4], [1, 3], [3]]);
  });

  it("does not leave for a dead end", () => {
    const graph = graphOf([
      lane(north(1.5, 0, 200), 50, [1, 2], { to: 0 }),
      lane(north(1.5, 200, 210), 50, [3], { j: 0 }),
      lane([[1.5, -200] as const, [11.5, -207] as const], 50, [4], { j: 0 }),
      lane(north(1.5, 210, 400), 50, [], { to: 1 }),
      // A yard: its only way on leads back to the crossing.
      lane([[11.5, -207] as const, [21.5, -207] as const], 30, [5], { to: 2 }),
      lane([[21.5, -207] as const, [21.5, -210] as const], 30, [6], { j: 2 }),
      lane([[21.5, -210] as const, [11.5, -210] as const], 30, [], { to: 0 }),
    ]);
    const known = createBlockages(graph);
    known.know({ x: 1.5, z: -300 });
    known.close({ x: 1.5, z: -300 }, 3, 90);
    const item = car(graph, 1, 0, 170, 5);
    run(graph, [item], DT, input({ obstacles: [wreck(300)], blockages: known }));
    expect([known.isShut(0), item.route]).toEqual([false, [1, 3]]);
  });

  it("goes on towards a closed street where every way on is closed", () => {
    const graph = fork();
    const known = createBlockages(graph);
    // The turn to the right is closed for good, and the car sees only then that its own way is, too.
    for (const [on, at] of [
      [1, { x: 1.5, z: -300 }],
      [2, { x: 50, z: -215 }],
    ] as const) {
      known.know(at);
      known.close(at, on, 60);
    }
    const item = car(graph, 1, 0, 130, 8);
    const things = [wreck(300), { ...wreck(215), x: 50 }];
    run(graph, [item], DT, input({ obstacles: things, blockages: known }));
    expect([known.isShut(0), item.route]).toEqual([true, [1]]);
  });

  /** A car that stands on lane 0 before a closed place, 10 m behind it, and what it does then. */
  function before(place: number, change: Partial<TrafficInput> = {}, others: TrafficCar[] = []) {
    const graph = twoWay();
    const known = createBlockages(graph);
    const at = { x: 1.5, z: -place };
    known.know(at);
    known.close(at, 0, place);
    const item = car(graph, 1, 0, place - 10);
    // Houses beside the thing: there is no way past it.
    const wall = (_: unknown, { z }: { z: number }) => (Math.abs(z + place) < 6 ? {} : undefined);
    const { obstacles = [], ...rest } = change;
    const given = input({
      obstacles: [wreck(place), ...obstacles],
      blockages: known,
      wall,
      ...rest,
    });
    // It asks the walls in several steps (REQ-073).
    run(graph, [item, ...others], 0.5, given);
    return { graph, item, given, known };
  }
  const person = (x: number, z: number): Obstacle => ({ x, z, radius: 0.3, heading: 0 });
  /** People on the other lane at these places. */
  const crowd = (...at: number[]) => at.map((z) => person(-1.5, z));

  it.each([
    ["nobody is near", 150, {}, true],
    ["somebody stands far from its arc", 150, { obstacles: [person(-9, -140)] }, true],
    ["somebody stands on its arc", 150, { obstacles: crowd(-140, -136, -132, -128, -124) }, false],
    ["the ground is free farther back", 150, { obstacles: crowd(-140, -136) }, true],
    ["a car of the police comes", 150, { obstacles: [police(-165)] }, false],
    ["that car drives away", 150, { obstacles: [police(-115)] }, true],
    ["a wall stands there", 150, { wall: () => ({}) }, false],
    ["the other lane ends there", 14, {}, false],
  ] as const)("turns round or stays where it is when %s", (_, place, change, turns) => {
    expect(before(place, change).item.turn !== undefined).toBe(turns);
  });

  it("turns round without a word about the walls, too", () => {
    const graph = twoWay();
    const known = createBlockages(graph);
    known.know({ x: 1.5, z: -150 });
    known.close({ x: 1.5, z: -150 }, 0, 150);
    const item = car(graph, 1, 0, 140);
    const both = [wreck(150), { ...wreck(150), x: -1.5 }];
    run(graph, [item], DT, input({ obstacles: both, blockages: known }));
    expect(item.turn).toMatchObject({ lane: 1, back: 0 });
  });

  it("does not turn round into a lane that is closed, too, or beside another one that turns", () => {
    const graph = twoWay();
    const known = createBlockages(graph);
    for (const [x, z, on, s] of [
      [1.5, -150, 0, 150],
      [-1.5, -120, 1, 180],
    ] as const) {
      known.know({ x, z });
      known.close({ x, z }, on, s);
    }
    const back = { ...wreck(120), x: -1.5 };
    expect(before(150, { obstacles: [back], blockages: known }).item.turn).toBeUndefined();
    const { turn } = before(150).item;
    expect(turn).toBeDefined();
    const other = { ...car(graph, 2, 0, 128), turn };
    expect(before(150, {}, [other]).item.turn).toBeUndefined();
  });

  it("waits in the middle of its turn for somebody who walks into it", () => {
    const { graph, item, given } = before(150);
    run(graph, [item], 2, given);
    expect(item).toMatchObject({ state: "turn", speed: 2, jammed: 0 });
    const { x, z, heading } = carPose(graph, item);
    const ahead = half + 0.4;
    const inWay = person(x + ahead * Math.sin(heading), z + ahead * Math.cos(heading));
    const done = item.turn?.done;
    run(graph, [item], 1, { ...given, obstacles: [...given.obstacles, inWay] });
    expect([item.speed, item.turn?.done, item.turn && item.jammed]).toEqual([
      0,
      done,
      expect.closeTo(1, 1),
    ]);
    run(graph, [item], 12, given);
    expect([item.lane, item.turn]).toEqual([1, undefined]);
  });

  it("turns round where the way ahead is closed, and drives back on the other lane", () => {
    const graph = twoWay();
    const known = createBlockages(graph);
    const box = { heading: Math.PI / 2, halfLength: 5, halfWidth: 0.9 };
    const thing: Obstacle = { ...wreck(150), box };
    // Houses on both sides of the street beside the thing.
    const wall = (_: unknown, to: { x: number; z: number }) =>
      Math.abs(to.x) > 3.2 && to.z < -140 && to.z > -160 ? {} : undefined;
    const cars = [car(graph, 1, 0, 100, 8), car(graph, 2, 0, 85, 8)];
    const { live, shared } = run(
      graph,
      cars,
      60,
      input({ obstacles: [thing], blockages: known, wall }),
    );
    expect(shared).toBe(false);
    expect(known.isShut(0)).toBe(true);
    // Both came back, and nobody stands before the thing any more.
    expect(live.filter(({ lane: on }) => on === 0)).toEqual([]);
  });
});
