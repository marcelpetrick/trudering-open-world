// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-087: people with a dog: who they are, their pauses and jogs, and the ways that fences close.
import { describe, expect, it } from "vitest";
import {
  CYCLE,
  DOG_NAMES,
  PAUSE_SECONDS,
  createClosedPaths,
  cycleOf,
  dogHome,
  dogOf,
  dogPlaces,
  gaitOf,
  nearCrossing,
  type Dog,
} from "../../../src/npc/dogWalkers";
import type { WalkGraph } from "../../../src/npc/graph";
import {
  PERSON_RADIUS,
  createPedestrian,
  legSwing,
  pedestrianMoving,
  pedestrianPose,
  pedestrianState,
  stepPedestrians,
  type Pedestrian,
  type PedestrianWorld,
} from "../../../src/npc/pedestrians";
import type { FenceBetween } from "../../../src/street/fenceBetween";
import { createFenceBetween } from "../../../src/street/fenceBetween";
import { graphOf, walkGraph } from "./fixtures";

const DT = 1 / 30;
/** One straight path from (0, 0) east to (400, 0). */
const { walk } = graphOf([], { xz: [0, 0, 4000, 0], e: [0, 1, 0] });

const world = (change: Partial<PedestrianWorld> = {}): PedestrianWorld => ({
  random: () => 0.5,
  insideFootprint: () => false,
  cars: [],
  pushers: [],
  boxes: [],
  ...change,
});
/** Somebody with a poodle, `cycle` m after their last pause. */
const owner = (change: Partial<Pedestrian> = {}): Pedestrian => ({
  ...createPedestrian(1, 0, 10, true, 1.3, 0.5, 7),
  dog: 2,
  ...change,
});
type Line = readonly [x: number, z: number];
const fence = (...p: Line[]): FenceBetween =>
  createFenceBetween({ hedges: [], fences: [{ p, h: 1 }] }, () => []);
const hedge = (...p: Line[]): FenceBetween =>
  createFenceBetween({ hedges: [{ p, h: 1 }], fences: [] }, () => []);

describe("who has a dog (REQ-087, A-87)", () => {
  const looks = Array.from({ length: 4000 }, (_, i) => i * 7919);

  it("is one in four of those who start alone, and nobody in a group", () => {
    const dogs = looks.filter((look) => dogOf(look, true, []) > 0).length;
    expect(dogs / looks.length).toBeGreaterThan(0.23);
    expect(dogs / looks.length).toBeLessThan(0.27);
    expect(looks.some((look) => dogOf(look, false, []) > 0)).toBe(false);
  });

  it("gives each new dog the rarest breed, and equally rare ones by hash", () => {
    const lucky = looks.filter((look) => dogOf(look, true, []) > 0);
    const living: Dog[] = [];
    for (const look of lucky.slice(0, 30)) {
      const before = [...living];
      living.push(dogOf(look, true, living));
      expect(dogOf(look, true, before)).toBe(living.at(-1));
      if (living.length % 3 === 0) expect(new Set(living.slice(-3))).toEqual(new Set([1, 2, 3]));
    }
    expect(new Set(lucky.map((look) => dogOf(look, true, [])))).toEqual(new Set([1, 2, 3]));
    expect(dogOf(lucky[0] as number, true, [1, 1, 2, 2, 3])).toBe(3);
    expect(DOG_NAMES).toEqual(["none", "shepherd", "poodle", "chihuahua"]);
  });

  it("has places for a fifth of the crowd", () => {
    expect([100, 101, 200, 600].map(dogPlaces)).toEqual([20, 21, 40, 120]);
  });

  it("starts anywhere in the rhythm", () => {
    const starts = looks.map(cycleOf);
    expect(Math.min(...starts)).toBeGreaterThanOrEqual(0);
    expect(Math.min(...starts)).toBeLessThan(1);
    expect(Math.max(...starts)).toBeLessThan(CYCLE);
    expect(Math.max(...starts)).toBeGreaterThan(CYCLE - 1);
  });

  it("puts the dog 0.45 m to the left and 0.35 m behind", () => {
    const out = { x: 0, z: 0 };
    // To the east: left is north (-z).
    dogHome({ x: 10, z: 5, heading: Math.PI / 2 }, out);
    expect([out.x, out.z]).toEqual([expect.closeTo(9.65, 9), expect.closeTo(4.55, 9)]);
    dogHome({ x: 10, z: 5, heading: 0 }, out);
    expect([out.x, out.z]).toEqual([expect.closeTo(10.45, 9), expect.closeTo(4.65, 9)]);
  });
});

describe("the rhythm of a walk with a dog (REQ-087)", () => {
  /** What somebody does over a time, as [state, seconds, metres] for each part. */
  function parts(person: Pedestrian, seconds: number, given = world(), paths: WalkGraph = walk) {
    const found: [string, number, number][] = [];
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      const before = pedestrianPose(paths, person);
      stepPedestrians(paths, [person], DT, given);
      const { x, z } = pedestrianPose(paths, person);
      const state = pedestrianState(paths, person);
      if (found.at(-1)?.[0] !== state) found.push([state, 0, 0]);
      const part = found.at(-1) as [string, number, number];
      part[1] += DT;
      part[2] += Math.hypot(x - before.x, z - before.z);
    }
    return found;
  }

  it("walks 20 m, jogs 20 m at 2.6 m/s, walks 50 m and pauses 4 s", () => {
    const person = owner();
    const [first, jog, second, pause, again] = parts(person, 75);
    expect([first, jog, second, pause, again].map((part) => part?.[0])).toEqual([
      "walk",
      "jog",
      "walk",
      "pause",
      "walk",
    ]);
    expect(first?.[2]).toBeCloseTo(20, 0);
    expect(jog?.[2]).toBeCloseTo(20, 0);
    expect((jog?.[2] ?? 0) / (jog?.[1] ?? 1)).toBeCloseTo(2.6, 1);
    expect(second?.[2]).toBeCloseTo(50, 0);
    expect((second?.[2] ?? 0) / (second?.[1] ?? 1)).toBeCloseTo(1.3, 2);
    expect(Math.abs((pause?.[1] ?? 0) - PAUSE_SECONDS)).toBeLessThan(2 * DT);
    expect(pause?.[2]).toBeCloseTo(0, 1);
    // A pause is no way that is blocked.
    expect([person.held, person.forward]).toEqual([0, true]);
  });

  it("never pauses or jogs without a dog", () => {
    expect(new Set(parts(owner({ dog: 0 }), 100).map(([state]) => state))).toEqual(
      new Set(["walk"]),
    );
    const person = owner({ dog: 0, cycle: CYCLE });
    stepPedestrians(walk, [person], DT, world());
    expect([person.t > 10, person.resting]).toEqual([true, 0]);
  });

  it("swings the legs wide in long steps while jogging, and not in a pause", () => {
    const jogging = owner({ cycle: 30 });
    const walking = owner({ cycle: 50 });
    const resting = owner({ cycle: CYCLE });
    for (const one of [jogging, walking, resting]) stepPedestrians(walk, [one], DT, world());
    expect([jogging, walking, resting].map(legSwing)).toEqual([0.7, 0.45, 0]);
    expect(jogging.phase).toBeCloseTo((2 * Math.PI * 2.6 * DT) / 2, 9);
    expect(walking.phase).toBeCloseTo((2 * Math.PI * 1.3 * DT) / 1.4, 9);
    expect([resting.phase, pedestrianMoving(resting)]).toEqual([0, false]);
  });

  it("waits with the pause until the way round a thing is over", () => {
    expect(gaitOf({ dog: 1, cycle: CYCLE, detour: true }, false)).toBe("walk");
    expect(gaitOf({ dog: 1, cycle: CYCLE, detour: false }, true)).toBe("walk");
    expect(gaitOf({ dog: 1, cycle: CYCLE, detour: false }, false)).toBe("pause");
    expect(gaitOf({ dog: 1, cycle: 19.9, detour: false }, false)).toBe("walk");
    expect(gaitOf({ dog: 1, cycle: 20, detour: false }, false)).toBe("jog");
    expect(gaitOf({ dog: 1, cycle: 40, detour: false }, false)).toBe("walk");
  });

  // A path of 40 m, two short ones of 2 m and 1 m, then a crossing of 10 m and a path behind it.
  const steps = graphOf([], {
    xz: [0, 0, 400, 0, 420, 0, 430, 0, 530, 0, 930, 0],
    e: [0, 1, 0, 1, 2, 0, 3, 2, 0, 3, 4, 1, 5, 4, 0],
  }).walk;

  it("knows a crossing 5 m ahead, also behind a corner", () => {
    const near = (change: Partial<Pedestrian>) => nearCrossing(steps, owner(change));
    expect([37.9, 38.1].map((t) => near({ t }))).toEqual([false, true]);
    expect(near({ t: 39, forward: false })).toBe(false);
    expect(near({ edge: 1, t: 0 })).toBe(true);
    expect(near({ edge: 3, t: 5 })).toBe(true);
    // Away from the crossing on the far path, and towards it.
    expect(near({ edge: 4, t: 38, forward: false })).toBe(false);
    expect([34.9, 35.1].map((t) => near({ edge: 4, t, forward: true }))).toEqual([false, true]);
    expect(near({ edge: 99 })).toBe(true);
  });

  it("neither pauses nor jogs on a crossing: the pause comes behind it", () => {
    const person = owner({ t: 37, cycle: CYCLE - 2 });
    let pausedAt = NaN;
    for (let i = 0; i < 30 / DT && Number.isNaN(pausedAt); i++) {
      stepPedestrians(steps, [person], DT, world({ random: () => 0.1 }));
      if (person.resting > 0) pausedAt = pedestrianPose(steps, person).x;
    }
    expect(pausedAt).toBeCloseTo(53, 0);
    const jogger = owner({ t: 30, cycle: 20 });
    const slow = parts(jogger, 10, world({ random: () => 0.1 }), steps).map(([state]) => state);
    expect(slow).toEqual(["jog", "walk", "cross"]);
  });

  it("ends a pause when a car comes", () => {
    const person = owner({ cycle: CYCLE });
    stepPedestrians(walk, [person], DT, world());
    expect(pedestrianState(walk, person)).toBe("pause");
    const playerCar = { x: 5, z: 0.5, heading: Math.PI / 2, speed: 10 };
    stepPedestrians(walk, [person], DT, world({ playerCars: [playerCar] }));
    expect([pedestrianState(walk, person), person.resting]).toEqual(["flee", 0]);
  });
});

describe("the ways that a dog can take (REQ-087)", () => {
  it("closes a path that a fence crosses in the middle or 0.6 m beside it", () => {
    const closed = (...p: Line[]) => createClosedPaths(walk, fence(...p))(0, true);
    expect(closed([50, -5], [50, 5])).toBe(true);
    expect(closed([50, 0.5], [50, 5])).toBe(true);
    expect(closed([50, -0.5], [50, -5])).toBe(true);
    expect(closed([50, 0.7], [50, 5])).toBe(false);
    expect(closed([0, 2], [400, 2])).toBe(false);
    // One that begins beside the path and runs along it, between the walker and the dog.
    expect(closed([50, 0.4], [52, 0.4])).toBe(true);
    expect(closed([50, -0.4], [52, -0.4])).toBe(true);
    // Across the very end of the path.
    expect(closed([399.9, -0.2], [399.9, 0.2])).toBe(true);
  });

  it("closes it for everybody by a fence, and by a hedge only with a dog (CR-09)", () => {
    const across = [
      [50, -5],
      [50, 5],
    ] as const;
    const [fenced, hedged] = [fence, hedge].map((of) => createClosedPaths(walk, of(...across)));
    expect([fenced?.(0, false), fenced?.(0, true)]).toEqual([true, true]);
    expect([hedged?.(0, false), hedged?.(0, true), hedged?.(0, false)]).toEqual([
      ...[false, true, false],
    ]);
  });

  it("looks at each path once, as the map has it", () => {
    const asked: string[] = [];
    const closed = createClosedPaths(walkGraph().walk, (...[, , , , which]) => {
      asked.push(which);
      return false;
    });
    expect(closed(0, true)).toBe(false);
    const once = asked.length;
    expect([closed(0, true), asked.length]).toEqual([false, once]);
    expect([closed(4, true), asked.length > once]).toEqual([false, true]);
    expect(new Set(asked)).toEqual(new Set(["built"]));
    const dot = graphOf([], { xz: [10, 10, 10, 10], e: [0, 1, 0] }).walk;
    expect(createClosedPaths(dot, fence([0, 1], [2, 1]))(0, true)).toBe(false);
  });

  /** From 1 to the corner of a fork: straight on over path 1, or to the side over path 2. */
  const fork = graphOf([], {
    xz: [0, 0, 400, 0, 800, 0, 400, 400],
    e: [0, 1, 0, 1, 2, 0, 1, 3, 0],
  }).walk;
  const taken = (closed: number[], random: number, dog: Dog = 2, hedged: number[] = []) => {
    const person = owner({ t: 39.99, dog, cycle: 50 });
    const given = world({
      random: () => random,
      closed: (edge, withDog) => closed.includes(edge) || (withDog && hedged.includes(edge)),
    });
    stepPedestrians(fork, [person], DT, given);
    return [person.edge, person.forward];
  };

  it("takes no closed path, and turns round where nothing else is left", () => {
    expect([0.1, 0.9].map((random) => taken([], random))).toEqual([
      [1, true],
      [2, true],
    ]);
    expect([0.1, 0.9].map((random) => taken([1], random))).toEqual([
      [2, true],
      [2, true],
    ]);
    expect([0.1, 0.9].map((random) => taken([2], random))).toEqual([
      [1, true],
      [1, true],
    ]);
    expect(taken([1, 2], 0.1)).toEqual([0, false]);
  });

  it("asks for somebody without a dog, too (CR-09)", () => {
    expect([0.1, 0.9].map((random) => taken([1], random, 0))).toEqual([
      [2, true],
      [2, true],
    ]);
    expect(taken([1, 2], 0.1, 0)).toEqual([0, false]);
    expect([0, 2].map((dog) => taken([], 0.1, dog as Dog, [1]))).toEqual([
      [1, true],
      [2, true],
    ]);
  });
});

describe("a dog in the way of a car (REQ-087)", () => {
  /** The place after the jump from a car that drives east along z = `line`, or undefined. */
  function jump(line: number, change: Partial<PedestrianWorld> = {}, dog: Dog = 2) {
    const person = owner({ t: 50, side: 0, dog, heading: Math.PI / 2, cycle: 50 });
    const playerCar = { x: 44, z: line, heading: Math.PI / 2, speed: 10 };
    const given = world({ playerCars: [playerCar], ...change });
    stepPedestrians(walk, [person], DT, given);
    if (pedestrianState(walk, person) !== "flee") return undefined;
    for (let i = 0; i < 0.4 / DT; i++) stepPedestrians(walk, [person], DT, world(change));
    return pedestrianPose(walk, person).z;
  }

  it("makes both flee when only the dog is near the line of the car", () => {
    // The walker is at z = 0 and the dog at z = -0.45: 2.4 and 1.95 m from the line.
    expect(jump(-2.4)).toBeCloseTo(0.2, 1);
    expect(jump(-2.4, {}, 0)).toBeUndefined();
    expect(jump(-2.5)).toBeUndefined();
    // On the other side the walker is the nearer one.
    expect(jump(1.9)).toBeCloseTo(-0.7, 1);
    expect(jump(2.1)).toBeUndefined();
  });

  it("starts in time for the dog, which is nearer to a car from behind", () => {
    // From 8 m on; the dog is 0.35 m behind.
    const flees = (x: number, dog: Dog) => {
      const person = owner({ t: 50, side: 0, dog, heading: Math.PI / 2, cycle: 50 });
      const playerCar = { x, z: 0, heading: Math.PI / 2, speed: 2 };
      stepPedestrians(walk, [person], DT, world({ playerCars: [playerCar] }));
      return pedestrianState(walk, person) === "flee";
    };
    expect([flees(41.8, 0), flees(41.8, 2), flees(41.5, 2)]).toEqual([false, true, false]);
  });

  it("jumps to the side without a fence first", () => {
    const north = fence([0, -1.5], [400, -1.5]);
    // The car is a little south of the walker, so the way north is the shorter one.
    expect(jump(0.2)).toBeCloseTo(-2.4, 1);
    expect(jump(0.2, { fenceBetween: north })).toBeCloseTo(2.8, 1);
    expect(jump(0.2, { fenceBetween: north }, 0)).toBeCloseTo(2.8, 1);
    // A hedge stops only a dog, and between two of them the jump is more important.
    const hedged = hedge([0, -1.5], [400, -1.5]);
    expect(jump(0.2, { fenceBetween: hedged }, 0)).toBeCloseTo(-2.4, 1);
    expect(jump(0.2, { fenceBetween: hedged })).toBeCloseTo(2.8, 1);
    const both = hedge([0, -1.5], [400, -1.5], [400, 1.5], [0, 1.5]);
    expect(jump(0.2, { fenceBetween: both })).toBeCloseTo(-2.4, 1);
  });

  it("jumps only out of the way of the car where a fence is nearer than a whole jump (CR-09)", () => {
    // North it is 1.35 m from the line of the car, and to the south stands a second fence.
    const near = fence([0, -1.4], [400, -1.4], [400, 2.4], [0, 2.4]);
    for (const dog of [0, 2] as const)
      expect(jump(0.2, { fenceBetween: near }, dog)).toBeCloseTo(0.2 - 1.3, 2);
    // Who is already beside the car stays there.
    const nearer = fence([0, -1], [400, -1], [400, 2.4], [0, 2.4]);
    expect(jump(1.35, { fenceBetween: nearer }, 0)).toBeCloseTo(0, 2);
  });

  it("stays put between two fences: nobody jumps over one (CR-09)", () => {
    const lane = fence([0, -1], [400, -1], [400, 1], [0, 1]);
    for (const dog of [0, 2] as const)
      expect(jump(0.2, { fenceBetween: lane }, dog)).toBeCloseTo(0, 1);
  });

  it("asks for the fences that stand now", () => {
    const asked = new Set<string>();
    jump(0.2, { fenceBetween: (...[, , , , which]) => asked.add(which).size === 0 });
    expect(asked).toEqual(new Set(["standing"]));
  });

  it("gets out of a car on the side without a fence", () => {
    // A car comes to stand over the walker between two houses, so they could not jump. North is
    // nearer.
    const box = { x: 50, z: 0.1, heading: Math.PI / 2, halfLength: 2, halfWidth: 0.9, speed: 2 };
    const place = (fenceBetween?: FenceBetween) => {
      const person = owner({ t: 50, side: 0, cycle: 50, heading: Math.PI / 2, fleeing: 0.5 });
      stepPedestrians(walk, [person], DT, world({ boxes: [box], fenceBetween }));
      return pedestrianPose(walk, person);
    };
    const end = (fenceBetween?: FenceBetween) => place(fenceBetween).z;
    const out = 0.9 + PERSON_RADIUS + 0.05;
    expect(end()).toBeCloseTo(0.1 - out, 6);
    expect(end(fence([0, -1], [400, -1]))).toBeCloseTo(0.1 + out, 6);
    // Between two fences they get out at the end of the car.
    const sides: Line[] = [
      [0, -1],
      [400, -1],
      [400, 1.2],
      [0, 1.2],
    ];
    expect(place(fence(...sides))).toMatchObject({ x: expect.closeTo(50 + 2 + 0.35, 6) as number });
    // Shut in on every side the nearest one holds with hedges, and nobody goes through a fence.
    const ring: Line[] = [
      [47, -1],
      [53, -1],
      [53, 1.2],
      [47, 1.2],
      [47, -1],
    ];
    const inner = ring.map(([x, z]): Line => [Math.sign(x - 50) * 2.1 + 50, z]);
    expect(end(hedge(...inner))).toBeCloseTo(0.1 - out, 6);
    expect(place(fence(...inner))).toMatchObject({ x: 50, z: expect.closeTo(0, 6) as number });
  });
});

describe("a dog walker and a thing in the way (REQ-087)", () => {
  /** The farthest place to each side on the way past a thing at (20, 0.9), and where they end. */
  function past(fenceBetween?: FenceBetween, dog: Dog = 2, side = 0.9) {
    const person = owner({ t: 14, side: 0.2, dog, cycle: 50 });
    const box = { x: 20, z: side, heading: 0, halfLength: 0.6, halfWidth: 0.5 };
    let [north, south] = [0, 0];
    for (let i = 0; i < 10 / DT; i++) {
      stepPedestrians(walk, [person], DT, world({ boxes: [box], fenceBetween }));
      const { z } = pedestrianPose(walk, person);
      [north, south] = [Math.min(north, z), Math.max(south, z)];
    }
    return { north, south, forward: person.forward, x: pedestrianPose(walk, person).x };
  }

  it("goes round it on the side without a fence", () => {
    // The north is nearer, but there is a fence between it and the path.
    const beside = fence([0, 0.1], [400, 0.1]);
    const free = past();
    expect([free.forward, free.x > 24]).toEqual([true, true]);
    expect([free.north < -0.6, free.south < 0.3]).toEqual([true, true]);
    const fenced = past(beside);
    expect([fenced.forward, fenced.x > 24]).toEqual([true, true]);
    expect(fenced.north).toBeGreaterThanOrEqual(0);
    expect(fenced.south).toBeGreaterThan(1.7);
    // Nor does anybody else go through it; only a hedge is no obstacle without a dog.
    const alone = past(beside, 0);
    expect([alone.north >= 0, alone.south > 1.7, alone.forward]).toEqual([true, true, true]);
    expect(past(hedge([0, 0.1], [400, 0.1]), 0)).toEqual(past(undefined, 0));
  });

  it("turns round between two fences", () => {
    // The thing leaves no room on the path: 0.3 m past it on one side and 1.5 m on the other.
    const lane: FenceBetween = (...args) =>
      fence([0, -0.25], [400, -0.25])(...args) || fence([0, 1.2], [400, 1.2])(...args);
    const turned = past(lane, 2, 0.6);
    expect([turned.forward, turned.x < 14]).toEqual([false, true]);
    expect(turned.south).toBeLessThan(1.2);
  });

  it("sees a fence that begins beside the thing or behind it", () => {
    // Free as far as x = 20.5: the way back to the path would lead through it.
    const behind = fence([20.5, 0.1], [400, 0.1]);
    const across = fence([20.2, 0.15], [20.2, -5]);
    for (const { north, south } of [past(behind), past(across)])
      expect([north >= 0, south > 1.7]).toEqual([true, true]);
  });
});
