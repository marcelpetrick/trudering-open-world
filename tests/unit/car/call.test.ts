// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-071: the called car drives up along the street, or appears on a free spot nearby.
import { describe, expect, it } from "vitest";
import {
  CALL,
  CALL_HINTS,
  callProblem,
  createCarCaller,
  type CallWorld,
} from "../../../src/car/call";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { redHatchback, tank } from "../../../src/car/spec";
import { distanceToCar, type CarPose } from "../../../src/game/mode";
import { STEP } from "../../../src/game/walker";
import { boxContact, type Box } from "../../../src/npc/collision";
import { RAMP_WIDTH, rampObstacle } from "../../../src/street/ramps";
import { graphOf, lane, straight } from "../npc/fixtures";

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
function worldOf(changes: Partial<CallWorld> = {}): CallWorld {
  const grid = createCarCollisionGrid([]);
  return {
    graph: straight(),
    spec: () => redHatchback,
    grid: () => grid,
    contains: () => true,
    inHouse: () => false,
    bodies: () => [],
    seen: () => false,
    ...changes,
  };
}

const player = { x: 3, z: -200 };
const away = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const reach = (pose: CarPose, from: Point = player) => distanceToCar(from, pose, redHatchback);

const boxAt = (x: number, z: number): Box => ({
  ...{ x, z, heading: 0 },
  ...{ halfLength: 0.3, halfWidth: 0.3 },
});

/** Calls and steps until the car has arrived; every pose on the way. */
function ride(world: CallWorld, from: Point = player) {
  const caller = createCarCaller(world);
  const first = caller.call(from);
  if (!first) throw new Error("no car came");
  const frames = [first];
  for (let step = 0; step <= CALL.seconds / STEP && caller.coming; step++) {
    const next = caller.step(from);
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
    expect(CALL_HINTS[problem].length).toBeGreaterThan(10);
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

  it("never comes into the high part of a ramp (REQ-067)", () => {
    const ramp = { x: 300, z: -200, heading: 0.4, length: 7, height: 0.9 };
    const { ring: outline, passing } = rampObstacle(ramp);
    const grid = createCarCollisionGrid([outline], [], 12, "fence", passing);
    const [sin, cos] = [Math.sin(ramp.heading), Math.cos(ramp.heading)];
    const along = (metres: number) => ({ x: ramp.x + metres * sin, z: ramp.z + metres * cos });
    const from = 0.42 * ramp.length;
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
    const contains = (_x: number, z: number) => z <= -199;
    const { first } = ride(worldOf({ contains }));
    expect(first.arrived).toBe(true);
    expect(first.pose.z).toBeLessThan(-199);
    expect(reach(first.pose)).toBeLessThanOrEqual(CALL.stopWithin);
  });

  it("never comes onto another car or a person", () => {
    const bodies = () => [boxAt(0, -200), boxAt(1, -198)];
    const { first } = ride(worldOf({ bodies, seen: () => true }));
    for (const body of bodies()) expect(reach(first.pose, body)).toBeGreaterThan(0.3);
  });

  it("does not come when there is no free spot at all", () => {
    const caller = createCarCaller(worldOf({ inHouse: () => true }));
    expect(caller.call(player)).toBeUndefined();
    expect(caller.coming).toBe(false);
  });

  it("waits behind somebody in the way and drives on", () => {
    let blocked = false;
    const caller = createCarCaller(worldOf({ bodies: () => (blocked ? [boxAt(0, -185)] : []) }));
    // Nobody is there when it is called.
    caller.call(player);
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
    caller.call(player);
    blocked = true;
    let last;
    let steps = 0;
    for (; caller.coming; steps++) last = caller.step(player);
    expect(steps).toBe(CALL.seconds / STEP);
    expect(last).toMatchObject({ speed: 0, arrived: true });
    expect(reach(last?.pose as CarPose)).toBeLessThanOrEqual(CALL.stopWithin);
  });

  it("stays where it is after 12 s when nothing is free any more", () => {
    let full = false;
    const world = worldOf({ inHouse: () => full, bodies: () => (full ? [boxAt(0, -185)] : []) });
    const caller = createCarCaller(world);
    const first = caller.call(player);
    full = true;
    let last = first;
    while (caller.coming) last = caller.step(player);
    expect(last).toMatchObject({ speed: 0, arrived: true });
    // Held up before the person, far from the player, and nowhere else to go.
    expect(last?.pose.z).toBeGreaterThan(-185);
    expect(last?.pose.z).toBeLessThan(first?.pose.z as number);
  });

  it("stops where it is when the player walks into its way close by", () => {
    let walker: Point = player;
    const caller = createCarCaller(worldOf({ bodies: () => [boxAt(walker.x, walker.z)] }));
    const first = caller.call(walker);
    // Half way up the street.
    walker = { x: 0, z: ((first?.pose.z ?? 0) + player.z) / 2 };
    let last;
    for (let step = 0; step < 600 && caller.coming; step++) last = caller.step(walker);
    expect(last?.arrived).toBe(true);
    expect(reach(last?.pose as CarPose, walker)).toBeLessThanOrEqual(CALL.stopWithin);
  });

  it("can be sent away again", () => {
    const caller = createCarCaller(worldOf());
    caller.call(player);
    expect(caller.coming).toBe(true);
    caller.cancel();
    expect(caller.coming).toBe(false);
    expect(caller.step(player)).toBeUndefined();
  });
});
