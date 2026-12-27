// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096, REQ-097: the way of a balloon through the air, and the first thing that it touches.
import { describe, expect, it, vi } from "vitest";
import type { Body } from "../../../src/game/bodies";
import {
  BALL_RADIUS,
  dropFrom,
  shotFrom,
  stepBalls,
  type Ball,
  type Burst,
  type ThrowWorld,
} from "../../../src/throws/flight";
import { line, yardOf, type Yard } from "./fixtures";

const MUZZLE = { x: 0, y: 2.12, z: 0, heading: 0 };
const PAINT = 0xe8352e;
const ball = (over: Partial<Ball> = {}): Ball => ({
  ...{ x: 0, y: 20, z: 0, vx: 0, vy: 0, vz: 0, age: 0, load: "paint", colour: PAINT },
  ...over,
});
type Others = Partial<Pick<ThrowWorld, "bodies" | "people">>;
/** Flies until the ball is gone; each place on its way, and its bursts. */
function fly(start: Ball, yard: Yard = {}, others: Others = {}) {
  const { solids } = yardOf(yard);
  const world: ThrowWorld = { solids, bodies: () => [], people: () => [], ...others };
  const balls = [start];
  const way = [{ ...start }];
  const bursts: Burst[] = [];
  for (let step = 0; step < 700 && balls.length > 0; step++) {
    stepBalls(balls, world, (burst) => bursts.push(burst));
    if (balls.length > 0) way.push({ ...start });
  }
  return { way, bursts, left: balls.length, seconds: (way.length - 1) / 60 };
}

describe("REQ-097: the arc of a shot", () => {
  it("rises to 3.6 m after 14 m and lands 35 m away after 1.4 s", () => {
    const { way, bursts, seconds } = fly(shotFrom(MUZZLE, 0, 0, PAINT));
    const top = way.reduce((best, at) => (at.y > best.y ? at : best));
    expect(top.y).toBeCloseTo(3.61, 1);
    expect(Math.abs(top.z - 14)).toBeLessThan(0.5);
    expect(bursts).toHaveLength(1);
    expect(bursts[0]).toMatchObject({ on: "ground", load: "paint", colour: PAINT, ny: 1 });
    expect(bursts[0]?.y).toBeCloseTo(0, 6);
    expect(Math.abs((bursts[0]?.z ?? 0) - 35)).toBeLessThan(1.2);
    expect(Math.abs(seconds - 1.38)).toBeLessThan(0.06);
  });

  it.each([
    [5, 3],
    [10, 3.5],
    [15, 3.6],
    [20, 3.3],
    [30, 1.7],
  ])("hits a wall %i m away at a height of %f m", (away, height) => {
    const wall = { x0: -5, x1: 5, z0: away + BALL_RADIUS, z1: away + 8, top: 9 };
    const [burst] = fly(shotFrom(MUZZLE, 0, 0, PAINT), { houses: [wall] }).bursts;
    expect(burst?.on).toBe("house");
    expect(burst?.nz).toBeCloseTo(-1, 9);
    expect(burst?.z).toBeCloseTo(away + BALL_RADIUS, 6);
    expect(Math.abs((burst?.y ?? 0) - height)).toBeLessThan(0.1);
  });

  it("goes where the gun points, and farther from a tank that drives", () => {
    const heading = 0.6;
    const speed = 60 / 3.6;
    const [vx, vz] = [Math.sin(heading) * speed, Math.cos(heading) * speed];
    const [burst] = fly(shotFrom({ ...MUZZLE, heading }, vx, vz, PAINT)).bursts;
    expect(Math.atan2(burst?.x ?? 0, burst?.z ?? 0)).toBeCloseTo(heading, 6);
    expect(Math.abs(Math.hypot(burst?.x ?? 0, burst?.z ?? 0) - 58)).toBeLessThan(1);
  });
});

describe("REQ-096: a balloon from the airplane", () => {
  /** How far below the horizon (degrees) the pilot sees the burst from their height above the ground. */
  function below(height: number) {
    const plane = { x: 3, y: height, z: 4, heading: Math.PI / 2, vx: 22, vy: 0, vz: 0 };
    const start = dropFrom(plane, "water", 0x8fd0ff);
    expect(start).toMatchObject({ x: 3, y: height - 0.6, z: 4, age: 0, load: "water" });
    const { x, vx, vy } = start;
    expect([vx - 22, vy]).toEqual([14, -3]);
    const { bursts, seconds } = fly(start);
    const burst = bursts[0] as Burst;
    expect(burst.z).toBeCloseTo(4, 6);
    expect(burst.x).toBeGreaterThan(x);
    return (Math.atan2(height, burst.x - (3 + 22 * seconds)) * 180) / Math.PI;
  }
  it("bursts ahead of the airplane, where the pilot sees it", () => {
    expect(below(12)).toBeGreaterThan(27);
    expect(below(12)).toBeLessThan(46);
    expect(below(30)).toBeLessThan(50);
  });
});

describe("the first contact", () => {
  const fast = { y: 0.8, vx: 0, vy: 0, vz: 93 };

  it("stops at a fence of 5 cm also at 93 m/s, before the house behind it", () => {
    const yard: Yard = {
      houses: [{ x0: -5, x1: 5, z0: 12, z1: 20, top: 9 }],
      street: { fences: [line([-10, 6], [10, 6], 1.2)] },
    };
    for (let offset = 0; offset < 1.6; offset += 0.1) {
      const [burst, ...more] = fly(ball({ ...fast, z: offset }), yard).bursts;
      expect(burst, `${offset}`).toMatchObject({ on: "barrier", nz: -1 });
      expect(burst?.z).toBeCloseTo(5.975, 6);
      expect(more).toEqual([]);
    }
  });

  it.each([
    ["hedge", { hedges: [line([-10, 10], [10, 10], 4)] }, "barrier"],
    ["garden wall", { fences: [line([-10, 10], [10, 10], 4)] }, "barrier"],
    ["lamp", { lamps: [[0, 10, 0]] }, "thing"],
    ["sign", { signs: [[0, 10, -Math.PI / 2, "205"]] }, "thing"],
  ] as const)("a shot at a house bursts on the %s in between", (_, street, on) => {
    const house = { x0: -5, x1: 5, z0: 16, z1: 24, top: 9 };
    const start = shotFrom({ ...MUZZLE, y: 1.2 }, 0, 0, PAINT);
    const { bursts } = fly(start, { houses: [house], street: street as never });
    expect(bursts).toHaveLength(1);
    expect(bursts[0]).toMatchObject({ on });
    expect(bursts[0]?.z).toBeLessThan(10);
  });

  it("bursts on a crown", () => {
    const trees = [{ x: 0, z: 12, height: 12, kind: 0, variant: 0 }] as const;
    const [burst] = fly(ball({ ...fast, y: 6, vz: 30 }), { trees }).bursts;
    expect(burst?.on).toBe("plant");
    expect(burst?.z).toBeLessThan(12);
  });

  it("bursts on a person, from the feet to the head, and not beside them", () => {
    const people = () => [{ x: 0, z: 6 }];
    const at = (over: Partial<Ball>) => fly(ball({ ...fast, ...over }), {}, { people }).bursts[0];
    const hit = at({});
    expect(hit).toMatchObject({ on: "person", nx: 0, ny: 1, nz: 0 });
    expect(hit?.z).toBeGreaterThan(5.4);
    expect(hit?.z).toBeLessThan(6);
    expect(at({ y: 1.95 })?.on).toBe("person");
    expect(at({ y: 2.1 })?.on).toBe("ground");
    expect(at({ x: 0.5 })?.on).toBe("person");
    expect(at({ x: 0.6 })?.on).toBe("ground");
  });

  it("bursts on a car up to its roof, or up to 1.6 m when nobody knows the height", () => {
    const car = { x: 0, z: 6, heading: Math.PI / 2, halfLength: 2.2, halfWidth: 0.9, speed: 0 };
    const at = (y: number, more: Partial<Body> = {}) =>
      fly(ball({ ...fast, y, x: 2 }), {}, { bodies: () => [{ ...car, ...more }] }).bursts[0];
    expect(at(1)).toMatchObject({ on: "body", nx: 0, ny: 1, nz: 0 });
    expect(at(1)?.z).toBeGreaterThan(4.8);
    expect(at(1)?.z).toBeLessThan(5.2);
    expect(at(1.75)?.on).toBe("body");
    expect(at(2)?.on).toBe("ground");
    expect(at(1.75, { height: 1.3 })?.on).toBe("ground");
    expect(at(2, { height: 2.4 })?.on).toBe("body");
    // It stands across the way: at 2.6 m to the side the ball flies past.
    const beside = fly(ball({ ...fast, x: 2.6 }), {}, { bodies: () => [car] }).bursts[0];
    expect(beside?.on).toBe("ground");
  });

  it("leaves the railing of a bridge to the barriers, which know its height", () => {
    const rail = { x: 0, z: 6, heading: Math.PI / 2, halfLength: 9, halfWidth: 0, speed: 0 };
    expect(fly(ball(fast), {}, { bodies: () => [rail] }).bursts[0]?.on).toBe("ground");
  });

  it("takes the person before the car, and both before the wall", () => {
    const people = () => [{ x: 0, z: 6 }];
    const body = { x: 0, z: 6, heading: 0, halfLength: 0.4, halfWidth: 0.4, speed: 0 };
    const houses = [{ x0: -5, x1: 5, z0: 5.9, z1: 9, top: 5 }];
    // The ball begins inside all of them.
    const start = () => ball({ y: 1, z: 5.8 });
    const bodies = () => [body];
    expect(fly(start(), { houses }, { people, bodies }).bursts[0]?.on).toBe("person");
    expect(fly(start(), { houses }, { bodies }).bursts[0]?.on).toBe("body");
    expect(fly(start(), { houses }).bursts[0]?.on).toBe("house");
  });

  it("bursts at once where it already touches something", () => {
    const houses = [{ x0: -5, x1: 5, z0: 0.1, z1: 5, top: 9 }];
    const { bursts, seconds } = fly(shotFrom(MUZZLE, 0, 0, PAINT), { houses });
    expect(seconds).toBe(0);
    expect(bursts[0]).toMatchObject({ on: "house", nz: -1, y: 2.12 });
  });
});

describe("the list of the balls", () => {
  it("loses each ball with its one burst, and keeps the others", () => {
    const { solids } = yardOf();
    const balls = [ball({ y: 0.3, vy: -5 }), ball({ y: 9 }), ball({ x: 4, y: 0.3, vy: -5 })];
    const second = balls[1];
    const seen: number[] = [];
    const world = { solids, bodies: () => [], people: () => [] };
    for (let step = 0; step < 3; step++) stepBalls(balls, world, ({ x }) => seen.push(x));
    expect(seen).toEqual([0, 4]);
    expect(balls).toEqual([second]);
  });

  it("forgets a ball that hits nothing in 10 s, without a burst", () => {
    const { bursts, left, seconds } = fly(ball({ y: 5000 }));
    expect([bursts.length, left]).toEqual([0, 0]);
    expect(seconds).toBeCloseTo(10 - 1 / 60, 6);
  });

  it("asks for bodies and people once in a step, and not at all without a ball", () => {
    const { solids } = yardOf();
    const world = { solids, bodies: vi.fn(() => []), people: vi.fn(() => []) };
    stepBalls([], world, () => undefined);
    expect([world.bodies.mock.calls.length, world.people.mock.calls.length]).toEqual([0, 0]);
    stepBalls([ball({ vz: 60 }), ball({ vz: 60 })], world, () => undefined);
    expect([world.bodies.mock.calls.length, world.people.mock.calls.length]).toEqual([1, 1]);
  });
});
