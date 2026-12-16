// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-031: people always jump clear of the player's car in time and shout; the car never
// touches a person, also at 200 km/h, beside a wall or in a narrow alley.
import { describe, expect, it } from "vitest";
import { CAR_LENGTH, CAR_WIDTH } from "../../../src/car/spec";
import type { Box } from "../../../src/npc/collision";
import {
  FLEE_LEAD,
  FLEE_PATH,
  FLEE_RANGE,
  FLEE_SPEED,
  JUMP_SECONDS,
  PERSON_RADIUS,
  createPedestrian,
  fleeRange,
  pedestrianPose,
  pedestrianState,
  stepPedestrians,
  type Pedestrian,
  type PedestrianEvent,
  type PedestrianWorld,
} from "../../../src/npc/pedestrians";
import { SHOUT_LINES, SHOUT_SECONDS } from "../../../src/npc/shout";
import { graphOf } from "./fixtures";

const DT = 1 / 30;
const KMH = 1 / 3.6;
/** One straight path from (0, 0) east to (100, 0) (the fixture stores decimetres). */
const { walk } = graphOf([], { xz: [0, 0, 1000, 0], e: [0, 1, 0] });

/** A person `t` m along the path walking east, `side` m to the right of its centre. */
function person(id: number, t: number, side = 0): Pedestrian {
  return createPedestrian(id, 0, t, true, 1.3, side, 7);
}

/** Gap between the person's body (a circle) and the car's box; negative when they overlap. */
function gap(walkPose: { x: number; z: number }, box: Box) {
  const fx = Math.sin(box.heading);
  const fz = Math.cos(box.heading);
  const dx = walkPose.x - box.x;
  const dz = walkPose.z - box.z;
  const along = Math.abs(dx * fx + dz * fz) - box.halfLength;
  const side = Math.abs(dx * fz - dz * fx) - box.halfWidth;
  const outside = Math.hypot(Math.max(along, 0), Math.max(side, 0));
  return (outside > 0 ? outside : Math.max(along, side)) - PERSON_RADIUS;
}

interface Drive {
  readonly kmh: number;
  readonly people: Pedestrian[];
  /** The car starts at (startX, z) and drives east along z. */
  readonly startX: number;
  readonly z?: number;
  readonly seconds: number;
  readonly insideFootprint?: (x: number, z: number) => boolean;
}

/**
 * Drives the player's car east at a constant speed. Returns the smallest gap seen and, per
 * person, the smallest sideways distance from the car's line while the car was alongside.
 */
function drive({ kmh, people, startX, z = 0, seconds, insideFootprint }: Drive) {
  const events: PedestrianEvent[] = [];
  let smallest = Infinity;
  const beside = people.map(() => Infinity);
  const speed = kmh * KMH;
  for (let step = 1; step <= Math.round(seconds / DT); step++) {
    const box: Box = {
      x: startX + speed * step * DT,
      z,
      heading: Math.PI / 2,
      halfLength: CAR_LENGTH / 2,
      halfWidth: CAR_WIDTH / 2,
    };
    const world: PedestrianWorld = {
      random: () => 0.9,
      insideFootprint: insideFootprint ?? (() => false),
      cars: [],
      pushers: [],
      boxes: [box],
      playerCar: { x: box.x, z: box.z, heading: box.heading, speed },
      onEvent: (event) => events.push(event),
    };
    stepPedestrians(walk, people, DT, world);
    people.forEach((someone, i) => {
      const pose = pedestrianPose(walk, someone);
      smallest = Math.min(smallest, gap(pose, box));
      if (Math.abs(pose.x - box.x) <= box.halfLength + PERSON_RADIUS) {
        beside[i] = Math.min(beside[i] ?? Infinity, Math.abs(pose.z - box.z));
      }
    });
  }
  return { smallest, events, beside };
}

describe("people never under the player's car (REQ-031)", () => {
  it("dodge any car faster than 1 m/s; slower cars only push", () => {
    expect(FLEE_SPEED).toBe(1);
    const calm = (kmh: number) => {
      const someone = person(1, 50);
      drive({ kmh, people: [someone], startX: 45, seconds: DT });
      return pedestrianState(walk, someone);
    };
    expect(calm(1.1 / KMH)).toBe("flee");
    expect(calm(0.9 / KMH)).toBe("walk");
  });

  it("warn earlier the faster the car comes, at least FLEE_RANGE", () => {
    const lead = JUMP_SECONDS + FLEE_LEAD;
    const reach = CAR_LENGTH / 2 + PERSON_RADIUS;
    expect(fleeRange(0)).toBe(FLEE_RANGE);
    expect(fleeRange(5)).toBe(FLEE_RANGE);
    expect(fleeRange(200 * KMH)).toBeCloseTo(200 * KMH * lead + reach, 12);
    expect(fleeRange(-200 * KMH)).toBeCloseTo(200 * KMH * lead + reach, 12);
    // At 200 km/h a person 30 m ahead jumps; one beyond the range does not yet.
    const range = fleeRange(200 * KMH);
    const near = person(1, 50);
    const far = person(2, 50);
    drive({ kmh: 200, people: [near], startX: 50 - (range - 0.1) - 200 * KMH * DT, seconds: DT });
    drive({ kmh: 200, people: [far], startX: 50 - (range + 0.1) - 200 * KMH * DT, seconds: DT });
    expect(pedestrianState(walk, near)).toBe("flee");
    expect(pedestrianState(walk, far)).toBe("walk");
  });

  for (const kmh of [10, 50, 200]) {
    it(`stay clear of a car at ${kmh} km/h driving straight at them`, () => {
      // On the car's line, 1 m to each side of it and 1.9 m off it: all within FLEE_PATH.
      const people = [person(1, 30), person(2, 45, 1), person(3, 60, -1), person(4, 75, 1.9)];
      const { smallest, events, beside } = drive({
        kmh,
        people,
        startX: 0,
        seconds: 95 / (kmh * KMH),
      });
      expect(smallest).toBeGreaterThan(0);
      // Each person jumps and shouts once, and the jump alone takes them out of the path.
      expect(events.map(({ id }) => id).sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
      for (const offset of beside) expect(offset).toBeGreaterThan(FLEE_PATH);
    });
  }

  it("land beyond the car's half width and the path, clear before it arrives", () => {
    const someone = person(1, 60);
    const { smallest, beside } = drive({ kmh: 200, people: [someone], startX: 0, seconds: 1.5 });
    expect(beside[0]).toBeGreaterThan(FLEE_PATH);
    // The jump alone kept them clear: never even close to the car.
    expect(smallest).toBeGreaterThan(FLEE_PATH - CAR_WIDTH / 2);
  });

  it("jump to the other side when a wall stands on theirs", () => {
    const someone = person(1, 60, 0.5);
    const wall = (_x: number, z: number) => z > 1.5;
    const { smallest, beside } = drive({
      kmh: 50,
      people: [someone],
      startX: 30,
      seconds: 4,
      insideFootprint: wall,
    });
    expect(beside[0]).toBeGreaterThan(FLEE_PATH);
    expect(smallest).toBeGreaterThan(0);
    // The jump went south (-z), away from the wall, across the car's line.
    drive({ kmh: 50, people: [person(2, 60, 0.5)], startX: 30, seconds: 4, insideFootprint: wall });
    const other = person(3, 60, 0.5);
    drive({ kmh: 50, people: [other], startX: 30, seconds: 2, insideFootprint: wall });
    expect(pedestrianPose(walk, other).z).toBeLessThan(-FLEE_PATH);
  });

  it("squeeze beside the car or get pushed along in front of it in a narrow alley", () => {
    // Walls 1.6 m from the centre: room between the car and the wall.
    const squeezed = person(1, 60, 0.2);
    const roomy = (_x: number, z: number) => Math.abs(z) > 1.6;
    const first = drive({
      kmh: 50,
      people: [squeezed],
      startX: 30,
      seconds: 4,
      insideFootprint: roomy,
    });
    expect(first.smallest).toBeGreaterThan(0);
    expect(roomy(0, pedestrianPose(walk, squeezed).z)).toBe(false);
    // Walls 1.1 m from the centre: no room beside the car, so they stay in front of it.
    const pushed = person(1, 60, 0.2);
    const tight = (_x: number, z: number) => Math.abs(z) > 1.1;
    const second = drive({
      kmh: 30,
      people: [pushed],
      startX: 40,
      seconds: 4,
      insideFootprint: tight,
    });
    expect(second.smallest).toBeGreaterThan(0);
    const carFront = 40 + 30 * KMH * 4 + CAR_LENGTH / 2;
    expect(pedestrianPose(walk, pushed).x).toBeGreaterThan(carFront);
  });

  it("shout a line for SHOUT_SECONDS when they jump", () => {
    expect(SHOUT_SECONDS).toBe(2);
    const someone = person(1, 50);
    expect(someone.shouting).toBe(0);
    drive({ kmh: 50, people: [someone], startX: 40, seconds: DT });
    expect(someone.shouting).toBeCloseTo(SHOUT_SECONDS, 9);
    expect(SHOUT_LINES[someone.line]).toBeDefined();
    expect(someone.shouts).toBe(1);
    const line = someone.line;
    // The bubble stays for 2 s, then goes.
    drive({ kmh: 0, people: [someone], startX: -100, seconds: SHOUT_SECONDS - 0.1 });
    expect(someone.shouting).toBeGreaterThan(0);
    expect(someone.line).toBe(line);
    drive({ kmh: 0, people: [someone], startX: -100, seconds: 0.2 });
    expect(someone.shouting).toBe(0);
  });
});
