// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-066, REQ-067, REQ-081: what the player sees and hears of a slide and of a landing, and the
// tracks on soft ground.
import { Group } from "three";
import { expect, test, vi } from "vitest";
import type { CarState } from "../../../src/car/physics";
import { buggy, redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { createStunts, newWheels } from "../../../src/car/stunts";
import type { Particle } from "../../../src/fx/particles";

const gripping = {
  yawRate: 0,
  lateralAccel: 0,
  slipAngle: 0,
  frontSlip: 0,
  rearSlip: 0,
  rearLocked: false,
  roadSteer: 0,
};
const at = (z: number, rearLocked: boolean, slipAngle = 0): CarState => ({
  x: 0,
  z,
  heading: 0,
  speed: 20,
  steerAngle: 0,
  tyres: { ...gripping, rearLocked, slipAngle },
});

/** The player who lands (REQ-104). */
const ONE = { id: 0 };

function setup({ soft }: { soft: number | undefined } = { soft: 0 }) {
  const puffs: Particle[] = [];
  const effects = {
    puff: (particle: Particle) => void puffs.push(particle),
    dust: vi.fn(),
    bump: vi.fn(),
  };
  const softAt = vi.fn((): number | undefined => soft);
  const eye = { x: 0, z: 0 };
  const eyes = [eye];
  const city = createStunts({
    parent: new Group(),
    groundAt: () => 2,
    softAt,
    effects,
    eyes: () => eyes,
  });
  const wheels = newWheels(0);
  /** The marks of the city with one vehicle. */
  const stunts = {
    mesh: city.mesh,
    follow: (id: number, car: Parameters<typeof city.follow>[1]) => {
      city.follow(id, car);
    },
    land: (car: CarState, spec: VehicleSpec, speed: number) => city.land(car, spec, speed, ONE),
    get marks() {
      return city.marks;
    },
    get tracks() {
      return city.tracks;
    },
    get slide() {
      return wheels.slide;
    },
    step(dt: number, car: CarState, spec: VehicleSpec) {
      city.drive(wheels, dt, car, spec);
      city.step(dt);
    },
  };
  const drive = (steps: number, locked: boolean, slipAngle = 0) => {
    for (let i = 0; i < steps; i++) stunts.step(1 / 60, at(i / 3, locked, slipAngle), redHatchback);
  };
  return { stunts, city, effects, puffs, drive, softAt, eye, eyes };
}

test("a slide of the tail leaves marks and smoke and is heard; grip leaves nothing", () => {
  const { stunts, puffs, drive } = setup();
  drive(60, false);
  expect([stunts.marks, puffs.length, stunts.slide]).toEqual([0, 0, undefined]);
  drive(60, true, 0.5);
  expect(stunts.marks).toBeGreaterThan(40);
  expect(stunts.slide).toEqual({ slip: 1, speed: 20, soft: false });
  // About 26 puffs a second from each rear wheel, behind the car and along its way.
  expect(puffs.length).toBeGreaterThanOrEqual(50);
  expect(puffs.length).toBeLessThanOrEqual(54);
  for (const { vx, y, z } of puffs) {
    expect(vx).toBeLessThan(0);
    expect(y).toBeCloseTo(2.1, 9);
    expect(z).toBeLessThan(20);
  }
  drive(1, false);
  expect(stunts.slide).toBeUndefined();
  // A new car has no tyre forces yet.
  stunts.step(1 / 60, { x: 0, z: 0, heading: 0, speed: 9, steerAngle: 0 }, redHatchback);
  expect(stunts.slide).toBeUndefined();
});

test("soft ground gives brown dust and a rustle", () => {
  // Also while the map of the soft ground is not loaded yet.
  for (const soft of [1, 0.5, undefined]) {
    const { stunts, puffs, drive } = setup({ soft });
    drive(30, true);
    expect(stunts.slide?.soft).toBe(true);
    const [first] = puffs as [Particle];
    expect(first.r).toBeGreaterThan(first.b);
  }
});

test("REQ-081 the mark, the smoke and the sound of a slide follow one rule at the edge of a lawn", () => {
  for (const [soft, earth] of [
    [0.25, false],
    [0.49, false],
    [0.5, true],
  ] as const) {
    const { stunts, puffs, drive } = setup({ soft });
    drive(31, true);
    expect(stunts.marks, `${soft}`).toBe(30);
    // Rubber is no track; torn earth is one.
    expect(stunts.tracks, `${soft}`).toBe(earth ? 30 : 0);
    expect(stunts.slide?.soft, `${soft}`).toBe(earth);
    const [first] = puffs as [Particle];
    expect(first.r > first.b + 0.05, `${soft}`).toBe(earth);
  }
});

test("REQ-081 with one wheel on the street the tail still squeals, and each wheel smokes by its ground", () => {
  const { stunts, puffs, drive, softAt } = setup();
  // The rear left wheel is at x > 0.
  softAt.mockImplementation(((x: number) => (x > 0 ? 1 : 0)) as () => number);
  drive(31, true);
  expect([stunts.marks, stunts.tracks]).toEqual([30, 15]);
  expect(stunts.slide?.soft).toBe(false);
  for (const { x, r, b } of puffs) expect(r > b + 0.05).toBe(x > 0);
});

test("REQ-066 tyres that push over the street mark it under the front only", () => {
  const { stunts, puffs } = setup();
  for (let i = 0; i < 31; i++) {
    const car = at(i / 3, false);
    stunts.step(1 / 60, { ...car, tyres: { ...gripping, frontSlip: 0.5 } }, redHatchback);
  }
  expect([stunts.marks, stunts.tracks, puffs.length]).toEqual([30, 0, 0]);
  expect(stunts.slide).toBeUndefined();
});

test("a landing raises dust under the wheels and shakes the view by its speed", () => {
  const { stunts, effects } = setup();
  const thump = stunts.land(at(0, false), redHatchback, 6);
  expect(effects.dust).toHaveBeenCalledTimes(4);
  expect(effects.dust).toHaveBeenCalledWith({ x: 0.78, y: 2, z: 1.3 }, 6);
  expect(effects.bump).toHaveBeenCalledWith(0.3, ONE);
  expect(thump).toBe(1);
  expect(stunts.land(at(0, false), redHatchback, 30)).toBe(1.5);
  expect(effects.bump).toHaveBeenLastCalledWith(0.6, ONE);
});

test("a small hop is only a small thump", () => {
  const { stunts, effects } = setup();
  expect(stunts.land(at(0, false), redHatchback, 1.5)).toBeCloseTo(0.25, 9);
  expect(effects.dust).not.toHaveBeenCalled();
  expect(effects.bump).not.toHaveBeenCalled();
});

/** Rolls straight on from z = 0 at 10 m/s. */
function roll(stunts: ReturnType<typeof setup>["stunts"], spec: VehicleSpec, steps = 60) {
  for (let i = 0; i < steps; i++)
    stunts.step(1 / 60, { x: 0, z: i / 6, heading: 0, speed: 10, steerAngle: 0 }, spec);
}

test("REQ-081 every vehicle leaves two tracks while it just rolls over soft ground", () => {
  for (const spec of [redHatchback, buggy, tank]) {
    const { stunts, puffs } = setup({ soft: 1 });
    roll(stunts, spec);
    // 9.8 m in pieces of 0.5 m, twice.
    expect([stunts.tracks, stunts.marks], spec.id).toEqual([38, 0]);
    expect(puffs).toHaveLength(0);
  }
});

test("REQ-081 no tracks on hard or unknown ground, in the air, and by a car that stands", () => {
  for (const soft of [0, undefined]) {
    const { stunts } = setup({ soft });
    roll(stunts, tank);
    expect([stunts.tracks, stunts.marks]).toEqual([0, 0]);
  }
  const { stunts } = setup({ soft: 1 });
  const flight = { y: 3, climb: 0, above: 1, top: 1, seconds: 1, length: 9 };
  for (let i = 0; i < 60; i++) stunts.step(1 / 60, { ...at(i / 6, true), flight }, redHatchback);
  for (let i = 0; i < 60; i++) stunts.step(1 / 60, { ...at(9, false), speed: 0 }, redHatchback);
  expect([stunts.tracks, stunts.marks]).toEqual([0, 0]);
});

test("REQ-081 a slide on grass tears the earth under the rear wheels, and under the front if they slide", () => {
  const { stunts, drive } = setup({ soft: 1 });
  drive(31, true);
  // 10 m in pieces of 0.67 m, by two wheels.
  expect([stunts.tracks, stunts.marks]).toEqual([30, 30]);
  const pushing = setup({ soft: 1 });
  for (let i = 0; i < 31; i++) {
    const car = at(i / 3, false);
    pushing.stunts.step(1 / 60, { ...car, tyres: { ...gripping, frontSlip: 0.5 } }, redHatchback);
  }
  expect([pushing.stunts.tracks, pushing.stunts.marks]).toEqual([60, 60]);
});

test("REQ-081 another car leaves the same light tracks", () => {
  const { stunts, softAt } = setup({ soft: 1 });
  for (let i = 0; i < 60; i++) {
    stunts.follow(7, { x: 40, z: i / 6, heading: 0 });
    stunts.step(1 / 60, { ...at(0, false), speed: 0 }, redHatchback);
  }
  expect([stunts.tracks, stunts.marks]).toEqual([38, 0]);
  softAt.mockReturnValue(undefined);
  stunts.follow(7, { x: 40, z: 10.5, heading: 0 });
  stunts.step(1 / 60, { ...at(0, false), speed: 0 }, redHatchback);
  expect(stunts.tracks).toBe(38);
});

test("REQ-082 cars with negative numbers break no track of the others", () => {
  const pieces = (ids: readonly number[]) => {
    const { stunts } = setup({ soft: 1 });
    for (let i = 0; i < 60; i++) {
      for (const id of ids) stunts.follow(id, { x: 4 * id, z: i / 6, heading: 0 });
      stunts.step(1 / 60, { x: 2, z: i / 6, heading: 0, speed: 10, steerAngle: 0 }, redHatchback);
    }
    return stunts.tracks;
  };
  expect(pieces([])).toBe(38);
  // Two police cars, and the first twelve that the tank has pressed.
  const pressed = Array.from({ length: 12 }, (_, i) => -1 - i);
  expect(pieces([0, 9, ...pressed])).toBe(38 * 15);
});

test("REQ-081 a car farther from the eye than its tracks show leaves none", () => {
  const { stunts, softAt, eye } = setup({ soft: 1 });
  const pass = (x: number) => {
    for (let i = 0; i < 60; i++) {
      stunts.follow(7, { x, z: i / 6, heading: 0 });
      stunts.step(1 / 60, { ...at(0, false), speed: 0 }, redHatchback);
    }
  };
  pass(200);
  expect(stunts.tracks).toBe(0);
  // The ground under it is not even asked: only the two rear wheels of the player ask.
  expect(softAt).toHaveBeenCalledTimes(2 * 60);
  eye.x = 100;
  pass(200);
  expect(stunts.tracks).toBe(38);
});

test("REQ-104 a car near the eye of the second view leaves its tracks too", () => {
  const { stunts, eyes } = setup({ soft: 1 });
  eyes.push({ x: 300, z: 0 });
  for (let i = 0; i < 60; i++) {
    stunts.follow(7, { x: 310, z: i / 6, heading: 0 });
    stunts.step(1 / 60, { ...at(0, false), speed: 0 }, redHatchback);
  }
  expect(stunts.tracks).toBe(38);
});

test("REQ-104 the vehicles of two players leave marks of their own, each with its slide", () => {
  const { city, puffs } = setup();
  const [red, blue] = [newWheels(0), newWheels(1)];
  for (let i = 0; i < 31; i++) {
    city.drive(red, 1 / 60, at(i / 3, true), redHatchback);
    city.drive(blue, 1 / 60, { ...at(i / 3, i > 15), x: 30 }, redHatchback);
    city.follow(0, { x: 60, z: i / 3, heading: 0 });
    city.step(1 / 60);
  }
  // Two strips of 15 pieces behind the first one, and two of 7 behind the other one.
  expect(city.marks).toBe(30 + 14);
  expect([red.slide?.slip, blue.slide?.slip]).toEqual([1, 1]);
  city.drive(blue, 1 / 60, { ...at(10, false), x: 30 }, redHatchback);
  expect([red.slide?.slip, blue.slide]).toEqual([1, undefined]);
  // The smoke of one does not wait for that of the other: 26 a second from each rear wheel.
  const of = (x: number) => puffs.filter((puff) => Math.abs(puff.x - x) < 5).length;
  expect(of(0)).toBe(2 * Math.floor((26 * 31) / 60));
  expect(of(30)).toBe(2 * Math.floor((26 * 15) / 60));
});

test("REQ-080 hidden marks count as gone: the effects hide them when their part goes off", () => {
  const { stunts, drive } = setup({ soft: 1 });
  drive(31, true);
  expect([stunts.tracks, stunts.marks]).toEqual([30, 30]);
  stunts.mesh.visible = false;
  expect([stunts.tracks, stunts.marks]).toEqual([0, 0]);
});
