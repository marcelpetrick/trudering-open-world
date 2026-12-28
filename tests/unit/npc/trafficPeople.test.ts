// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-091: cars pass people beside them slowly and go between the groups of people on a crossing.
import { describe, expect, it, vi } from "vitest";
import { boxGap } from "../../../src/cars/collision";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import {
  boxAt,
  carPose,
  createCar,
  lightsOff,
  stepTraffic,
  type Obstacle,
  type TrafficCar,
  type TrafficInput,
} from "../../../src/npc/traffic";
import { createRng } from "../../../src/rng";
import { graphOf, lane, straight } from "./fixtures";

const DT = 1 / 30;
const RADIUS = 0.3;
const [{ length: LENGTH, width: WIDTH }] = CAR_SHAPES;
const half = LENGTH / 2;
/** So far (m) from the middle of the car somebody touches it, and is clear of it. */
const TOUCH = WIDTH / 2 + RADIUS;
const CLEAR = TOUCH + 0.1;

// The lane leads north from (0, 0), so its right side is east.
const [NORTH, WEST, EAST] = [Math.PI, -Math.PI / 2, Math.PI / 2];
const road = straight(400, 50);

const car = (s: number, speed: number, graph = road): TrafficCar =>
  createCar(graph, { id: 1, lane: 0, s, speed, variant: 0, paint: 0 }, () => 0);

function step(one: TrafficCar, obstacles: Obstacle[], change: Partial<TrafficInput> = {}) {
  stepTraffic(road, [one], DT, {
    obstacles,
    trafficLightState: lightsOff,
    pick: () => 0,
    ...change,
  });
}

/** Somebody `east` m beside the lane and `north` m along it. */
const person = (east: number, north: number, more: Partial<Obstacle> = {}): Obstacle => ({
  x: east,
  z: -north,
  radius: RADIUS,
  heading: NORTH,
  ...more,
});

/** What the car does about somebody whose edge is `gap` m before its front: the change of its speed. */
function change(speed: number, gap: number, east: number, more: Partial<Obstacle>, shift = 0) {
  const one = car(50, speed);
  if (shift !== 0) Object.assign(one, { shift, pass: { width: shift, until: 400 } });
  step(one, [person(east, 50 + half + RADIUS + gap, more)]);
  return one.speed - speed;
}
const FREE = change(0, 1, 50, {});
/** True when a standing car 1 m before the person drives off as on a free street. */
const drivesOff = (east: number, more: Partial<Obstacle>, shift = 0) =>
  change(0, 1, east, more, shift) === FREE;

describe("the work for people beside the way (REQ-073)", () => {
  // This lane leads north-east, so many sidewalks are in the rectangle around it.
  const slant = graphOf([
    lane(
      [
        [0, 0],
        [300, -300],
      ],
      50,
      [],
      { to: 0 },
    ),
  ]);
  const beside = (right: number, along: number, more: Partial<Obstacle> = {}) =>
    person((along + right) * Math.SQRT1_2, (along - right) * Math.SQRT1_2, more);
  const asked = (obstacles: Obstacle[]) => {
    const one = car(50, 8, slant);
    const atan2 = vi.spyOn(Math, "atan2");
    stepTraffic(slant, [one], DT, { obstacles, trafficLightState: lightsOff, pick: () => 0 });
    const calls = atan2.mock.calls.length;
    atan2.mockRestore();
    return calls;
  };

  it("has no car that needs more room beside somebody than the band in which it stops", () => {
    // The band reaches 1.3 m from the middle of the lane (LANE_HALF_WIDTH), the room beside 0.1 m.
    const widest = Math.max(...CAR_SHAPES.map(({ width }) => width));
    expect(widest / 2 + 0.1).toBeLessThan(1.3);
  });

  it("does not ask for the lane beside somebody on a sidewalk", () => {
    const none = asked([]);
    expect(asked([beside(1.5, 70)])).toBeGreaterThan(none);
    expect(asked([beside(1.7, 70), beside(-3, 70)])).toBe(none);
    // Somebody who crosses may come into the way.
    expect(asked([beside(3, 70, { crosses: true })])).toBeGreaterThan(none);
  });
});

describe("somebody beside the way of a car (REQ-091)", () => {
  /** The slowest speed, and the one beside them, of a car that comes at 13 m/s. */
  function pass(east: number, more: Partial<Obstacle> = {}) {
    const one = car(0, 13);
    let [slowest, beside] = [Infinity, 0];
    for (let i = 0; i < 25 / DT; i++) {
      step(one, [person(east, 60, more)]);
      slowest = Math.min(slowest, one.speed);
      if (Math.abs(one.s - 60) < 0.2) beside = one.speed;
    }
    return { slowest, beside, s: one.s };
  }

  it.each([1, -1])("is passed at 11 km/h when they walk along it (side %i)", (side) => {
    const { slowest, beside, s } = pass(side * (CLEAR + 0.01));
    expect(slowest).toBeGreaterThan(2.7);
    expect(beside).toBeLessThan(4.2);
    expect(s).toBeGreaterThan(150);
  });

  it("stops the car when there is not enough room beside them", () => {
    const { slowest, s } = pass(CLEAR - 0.01);
    expect(slowest).toBeLessThan(0.05);
    expect(s).toBeLessThan(60 - half - RADIUS);
  });

  it("stops the car when they come nearer by 0.3 m/s or more", () => {
    expect(drivesOff(CLEAR + 0.05, { heading: WEST, pace: 0.31 })).toBe(false);
    expect(drivesOff(CLEAR + 0.05, { heading: WEST, pace: 0.29 })).toBe(true);
    expect(drivesOff(-CLEAR - 0.05, { heading: EAST, pace: 0.31 })).toBe(false);
    // Away from the car they may walk at any pace.
    expect(drivesOff(CLEAR + 0.05, { heading: EAST, pace: 2 })).toBe(true);
    // Without a pace they count as walking.
    expect(drivesOff(CLEAR + 0.05, { heading: WEST })).toBe(false);
  });

  it.each([
    ["before", -1.5],
    ["behind", 1.5],
  ])("needs room for the body of a car that turns, 1.5 m %s the bend", (_, past) => {
    // The lane turns by 0.4 rad to the east at 50 m, so the body of the car sweeps to the west there.
    const [sin, cos] = [Math.sin(0.4), Math.cos(0.4)];
    const bend = graphOf([
      lane(
        [
          [0, 0],
          [0, -50],
          [40 * sin, -50 - 40 * cos],
        ],
        30,
        [],
        { to: 0 },
      ),
    ]);
    const aside = CLEAR + 0.05;
    const waits = { heading: EAST, pace: 0 };
    const beside =
      past < 0
        ? person(-aside, 50 + past, waits)
        : person(past * sin - aside * cos, 50 + past * cos + aside * sin, waits);
    const drive = (obstacle: Obstacle) => {
      const one = car(20, 5, bend);
      let nearest = Infinity;
      for (let i = 0; i < 20 / DT && one.s < 75; i++) {
        stepTraffic(bend, [one], DT, {
          obstacles: [obstacle],
          trafficLightState: lightsOff,
          pick: () => 0,
        });
        const point = { x: obstacle.x, z: obstacle.z, heading: 0, halfLength: 0, halfWidth: 0 };
        nearest = Math.min(nearest, boxGap(boxAt(one, carPose(bend, one)), point) - RADIUS);
      }
      return { s: one.s, nearest };
    };
    const { s, nearest } = drive(beside);
    expect(nearest).toBeGreaterThan(0);
    expect(s).toBeLessThan(50 + past);
    // On the straight part the same room is enough.
    expect(drive(person(-aside, 40, waits)).s).toBeGreaterThan(74);
  });

  it("does not turn its rear into somebody who walks beside it, but goes when they only stand", () => {
    // The lane turns by 0.4 rad to the east at 50 m. The rear of a car just before it sweeps west.
    const bend = graphOf([
      lane(
        [
          [0, 0],
          [0, -50],
          [40 * Math.sin(0.4), -50 - 40 * Math.cos(0.4)],
        ],
        30,
        [],
        { to: 0 },
      ),
    ]);
    const speedAfter = (east: number, north: number, pace: number) => {
      const one = car(49.9, 0, bend);
      const obstacles = [person(east, north, { pace, crosses: true })];
      stepTraffic(bend, [one], DT, { obstacles, trafficLightState: lightsOff, pick: () => 0 });
      return one.speed;
    };
    const rear = 49.9 - half + 0.3;
    expect(speedAfter(-TOUCH - 0.05, rear, 1.1)).toBe(0);
    expect(speedAfter(-TOUCH - 0.05, rear, 0)).toBeGreaterThan(0);
    // The rear moves away from the other side, and does not reach far.
    expect(speedAfter(TOUCH + 0.05, rear, 1.1)).toBeGreaterThan(0);
    expect(speedAfter(-TOUCH - 1.5, rear, 1.1)).toBeGreaterThan(0);
  });

  it("does not slow a car that stops before them, whoever it sees first", () => {
    const stops = person(0, 90, { heading: WEST, pace: 0 });
    const beside = person(CLEAR + 0.01, 92);
    const speedWith = (obstacles: Obstacle[]) => {
      const one = car(50, 13);
      step(one, obstacles);
      return one.speed;
    };
    expect(speedWith([beside, stops])).toBe(speedWith([stops]));
    expect(speedWith([stops, beside])).toBe(speedWith([stops]));
    expect(speedWith([stops, { ...beside, z: -80 }])).toBeLessThan(speedWith([stops]));
  });

  it("matters as before when it is the player, or when nobody knows where they look", () => {
    expect(drivesOff(CLEAR + 0.05, { player: true })).toBe(false);
    expect(drivesOff(CLEAR + 0.05, { heading: undefined } as unknown as Obstacle)).toBe(false);
  });

  it("does not stop a car whose front has passed them, unless they touch it", () => {
    const beside = { heading: WEST, pace: 1.4, crosses: true };
    expect(change(0, -RADIUS - 0.01, TOUCH + 0.01, beside)).toBe(FREE);
    expect(change(0, -RADIUS + 0.01, TOUCH + 0.01, beside)).toBeLessThan(FREE);
    expect(change(0, -RADIUS - 0.01, TOUCH - 0.01, beside)).toBeLessThan(FREE);
  });

  it("counts from the place of a car that passes something, not from its lane", () => {
    // The car is 3 m to the left (west), so somebody there is in its way and one on the lane is not.
    expect(drivesOff(-3, {}, 3)).toBe(false);
    expect(drivesOff(-3 + CLEAR + 0.01, {}, 3)).toBe(true);
    expect(drivesOff(-3, {})).toBe(true);
  });

  it("at the kerb stops the car only where they stand in its way", () => {
    const waits = { heading: WEST, pace: 0, crosses: false };
    expect(drivesOff(CLEAR + 0.01, waits)).toBe(true);
    expect(drivesOff(CLEAR - 0.01, waits)).toBe(false);
    // Somebody who stops on the crossing does not leave the way of the car.
    expect(drivesOff(0, { heading: WEST, pace: 0, crosses: true })).toBe(false);
  });
});

describe("the gap in a stream of people (REQ-091)", () => {
  /** The time (s) for `distance` m from `speed` m/s at 1.5 m/s². */
  const time = (speed: number, distance: number) =>
    (Math.sqrt(speed ** 2 + 3 * distance) - speed) / 1.5;

  it.each([
    [1, WEST],
    [-1, EAST],
  ])("is long enough when the next one comes 0.5 s after the car (side %i)", (side, heading) => {
    const comes = time(0, 1 + 2 * RADIUS) + 0.5;
    const at = (seconds: number) =>
      drivesOff(side * (CLEAR + seconds), { heading, pace: 1, crosses: true });
    expect([at(comes + 0.02), at(comes - 0.02)]).toEqual([true, false]);
    // Only on a crossing: beside the street people turn at the corner.
    expect(drivesOff(side * (CLEAR + 0.5), { heading, pace: 1 })).toBe(true);
  });

  it.each([
    ["on their way out", 0.5, EAST, CLEAR - 0.5],
    ["with the middle before them", 0.5, WEST, CLEAR + 0.5],
  ])("is long enough when somebody %s is gone 1 s before the car", (_, east, heading, way) => {
    const arrives = time(10, 30) - 1;
    const at = (seconds: number) =>
      change(10, 30, east, { heading, pace: way / seconds, crosses: true });
    const free = change(10, 30, 50, {});
    expect(at(arrives - 0.02)).toBe(free);
    expect(at(arrives + 0.02)).toBeLessThan(free);
  });

  it("looks 4 m to each side of the lane", () => {
    const comes = { heading: WEST, pace: 2.4, crosses: true };
    expect(drivesOff(4 + RADIUS + 0.01, comes)).toBe(true);
    expect(drivesOff(4 + RADIUS - 0.01, comes)).toBe(false);
  });

  it("does not count somebody beyond the end of a lane that the car turns off", () => {
    const turn = graphOf([
      lane(
        [
          [0, 0],
          [0, -60],
        ],
        50,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [0, -60],
          [60, -60],
        ],
        50,
        [],
        { j: 0 },
      ),
    ]);
    const speedWith = (north: number) => {
      const one = car(50, 5, turn);
      const walks = person(0, north, { heading: EAST, pace: 1, crosses: true });
      stepTraffic(turn, [one], DT, {
        obstacles: [walks],
        trafficLightState: lightsOff,
        pick: () => 0,
      });
      return one.speed;
    };
    expect(speedWith(63.5)).toBe(speedWith(300));
    expect(speedWith(61)).toBeLessThan(speedWith(300));
  });
});

describe("a car that stands for people (REQ-091)", () => {
  const crossing = person(0, 50 + half + 2, { heading: EAST, pace: 0.1, crosses: true });
  const stand = (one: TrafficCar, seconds: number, who: Obstacle, more?: Partial<TrafficInput>) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) step(one, [who], more);
    return one.asks;
  };

  it("asks for its turn after 3 s, but not somebody at the kerb who is in its way", () => {
    const one = car(50, 0);
    expect(stand(one, 2.9, crossing)).toBe(false);
    expect(stand(one, 0.3, crossing)).toBe(true);
    expect(stand(one, DT, { ...crossing, pace: 0, crosses: false })).toBe(false);
    expect(stand(one, DT, crossing)).toBe(true);
  });

  it("keeps its turn while it starts, and gives it back once it drives", () => {
    const one = car(50, 0);
    stand(one, 4, crossing);
    const gone = person(50, 50);
    const asked: number[] = [];
    while (one.speed < 2) {
      step(one, [gone]);
      if (one.asks) asked.push(one.speed);
    }
    expect(Math.max(...asked)).toBeCloseTo(1, 0);
    expect([one.asks, one.yielded]).toEqual([false, 0]);
  });

  it("gives its turn back when something else holds it", () => {
    const one = car(50, 0);
    stand(one, 4, crossing);
    const trunk: Obstacle = { x: 0, z: -50 - half - 2.5, radius: 0.5, wreck: true };
    expect(stand(one, 2 * DT, trunk)).toBe(false);
    expect(one.yielded).toBe(0);
  });

  /**
   * An endless stream: every second somebody comes to the kerb 5 m from the lane and walks over at
   * 1.4 m/s. With `polite` who has not started waits for a car that asks, at most 8 s.
   */
  function stream(polite: boolean) {
    const one = car(20, 10);
    const people: { east: number; waited: number }[] = [];
    let [passed, longest, nearest] = [Infinity, 0, Infinity];
    for (let i = 0; i < 60 / DT && passed === Infinity; i++) {
      if (i % Math.round(1 / DT) === 0) people.push({ east: -5, waited: 0 });
      for (const body of people) {
        const stays = body.east === -5 && polite && one.asks === true && body.waited < 8;
        if (stays) body.waited += DT;
        else body.east += 1.4 * DT;
        longest = Math.max(longest, body.waited);
      }
      const walking = people.filter(({ east }) => east < 6);
      const bodies = walking.map(({ east }) =>
        person(east, 60, { heading: EAST, pace: east === -5 ? 0 : 1.4, crosses: east !== -5 }),
      );
      step(one, bodies);
      const box = boxAt(one, carPose(road, one));
      for (const { x, z } of bodies) {
        const point = { x, z, heading: 0, halfLength: 0, halfWidth: 0 };
        nearest = Math.min(nearest, boxGap(box, point) - RADIUS);
      }
      if (one.s - half > 60 + RADIUS) passed = i * DT;
    }
    return { passed, longest, nearest };
  }

  it("gets through an endless stream of people who let it go, and nobody waits longer than 8 s", () => {
    expect(stream(false).passed).toBe(Infinity);
    const { passed, longest, nearest } = stream(true);
    expect(passed).toBeLessThan(25);
    expect(longest).toBeLessThan(8 + DT);
    expect(longest).toBeGreaterThan(1);
    expect(nearest).toBeGreaterThan(0);
  });
});

it("a car never drives into somebody who crosses, at 400 seeded crossings (REQ-091)", () => {
  const rng = createRng(5);
  let [nearest, stops] = [Infinity, 0];
  for (let k = 0; k < 400; k++) {
    const one = car(rng.range(0, 50), rng.range(0, 13.9));
    const side = rng.next() < 0.5 ? 1 : -1;
    const kerb = rng.range(1.5, 5);
    // People start when no car that drives is within 18 m, as in the game.
    const people = Array.from({ length: 1 + rng.int(3) }, () => ({
      way: -rng.range(0, 6),
      pace: rng.range(0.8, 2),
      started: false,
    }));
    let slowest = Infinity;
    for (let i = 0; i < 30 / DT && one.s < 80; i++) {
      const pose = carPose(road, one);
      for (const body of people) {
        const free = one.speed <= 1 || Math.abs(one.s - 60) >= 18;
        const next = body.way + body.pace * DT;
        if (next > 0 && !body.started && !free) continue;
        body.started = next > 0;
        // Nobody walks into the side of a car.
        const east = side * (Math.max(0, next) - kerb);
        const point = { x: east, z: -60, heading: 0, halfLength: 0, halfWidth: 0 };
        if (body.started && boxGap(boxAt(one, pose), point) < RADIUS) continue;
        body.way = next;
      }
      const bodies = people.map(({ way, pace, started }) =>
        person(side * (Math.max(0, way) - kerb), 60, {
          heading: side > 0 ? EAST : WEST,
          pace: started ? pace : 0,
          crosses: started,
        }),
      );
      const before = one.s;
      step(one, bodies);
      slowest = Math.min(slowest, one.speed);
      const box = boxAt(one, carPose(road, one));
      if (one.s === before) continue;
      for (const { x, z } of bodies) {
        // The kerb itself is up to 1.5 m from the lane: who stands there is beside the car.
        const point = { x, z, heading: 0, halfLength: 0, halfWidth: 0 };
        nearest = Math.min(nearest, boxGap(box, point) - RADIUS);
      }
    }
    if (slowest < 1) stops++;
  }
  expect(nearest).toBeGreaterThan(-1e-9);
  expect(stops).toBeGreaterThan(20);
}, 30_000);
