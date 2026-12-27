// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-039: thrown traffic cars as wrecks: the cap, chain hits and the removal out of view.
import { describe, expect, it } from "vitest";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import {
  FLIGHT_STEP,
  MAX_FLIGHT_SECONDS,
  bottomHeight,
  type FlightWorld,
} from "../../../src/cars/flight";
import {
  CLEARS_CARS,
  KEEP_HIT_SECONDS,
  MAX_WRECKS,
  UNSEEN_SECONDS,
  createPileup,
  wreckHeight,
  type LaneCar,
  type Wreck,
  type WreckEvent,
} from "../../../src/cars/pileup";
import { FLAT_HEIGHT } from "../../../src/cars/press";
import { flatPress, hitAt } from "../npc/fixtures";

const flat: FlightWorld = { groundAt: () => 0 };
const shape = CAR_SHAPES[1] as (typeof CAR_SHAPES)[number];

/** What a hit gives a car of the mass of the hitter: BOUNCE 0.15 over two masses. */
const SHARE = 1.15 / 2;

function laneCar(id: number, x: number, z: number, heading = 0, speed = 0): LaneCar {
  return {
    car: { id, variant: 1, paint: 0x2d5a96, speed },
    box: { x, z, heading, halfLength: shape.length / 2, halfWidth: shape.width / 2, speed },
  };
}

/** A side hit from -x at kmh on a car standing at x, z, facing +z. */
function sideHit(x: number, z: number, kmh: number) {
  return hitAt([x - shape.width / 2, z], [-1, 0], kmh);
}

/** A hit from behind at kmh on a car standing at x, z, facing +z. */
function rearHit(x: number, z: number, kmh: number) {
  return hitAt([x, z - shape.length / 2], [0, -1], kmh);
}

describe("pile-up of thrown cars", () => {
  it("throws a traffic car from its pose and speed, and reports it", () => {
    const events: WreckEvent[] = [];
    const pileup = createPileup(flat, (event) => events.push(event));
    const thrown = pileup.throwCar(
      laneCar(7, 3, 4, 0, 5).car,
      { x: 3, z: 4, heading: 0 },
      sideHit(3, 4, 30),
    );
    // Two cars of one mass share the push: 1.15 / 2 of the speed (REQ-068).
    const push = SHARE * (30 / 3.6);
    expect(thrown?.closing).toBeCloseTo(30 / 3.6, 12);
    expect(thrown?.kick[0]).toBeCloseTo(-push, 12);
    const [wreck] = pileup.wrecks;
    expect(wreck?.id).toBe(7);
    expect([wreck?.startX, wreck?.startZ]).toEqual([3, 4]);
    // The hitter rubs along the side of the moving car: that costs the car up to 0.35 of the push.
    expect(wreck?.body.vz).toBeCloseTo(5 - 0.35 * push, 12);
    expect(wreck?.body.vx).toBeCloseTo(push, 12);
    expect(wreck?.body.halfLength).toBe(shape.length / 2);
    expect(events).toEqual([
      {
        kind: "thrown",
        id: 7,
        x: 3 - shape.width / 2,
        y: 0.55,
        z: 4,
        speed: 30 / 3.6,
        dent: [1, 0, 0],
      },
    ]);
    expect(pileup.has(7)).toBe(true);
    expect(pileup.has(8)).toBe(false);
  });

  it("keeps at most MAX_WRECKS and gives up the resting one out of view longest", () => {
    const pileup = createPileup(flat);
    for (let id = 1; id <= MAX_WRECKS; id++) {
      pileup.throwCar(
        laneCar(id, id * 20, 0).car,
        { x: id * 20, z: 0, heading: 0 },
        sideHit(id * 20, 0, 20),
      );
    }
    expect(pileup.wrecks).toHaveLength(MAX_WRECKS);
    // All still slide: there is no room for a seventh.
    expect(
      pileup.throwCar(laneCar(99, 0, 50).car, { x: 0, z: 50, heading: 0 }, sideHit(0, 50, 20)),
    ).toBeUndefined();
    for (let t = 0; t < 120; t++) pileup.step([]);
    expect(pileup.wrecks.every(({ body }) => body.resting)).toBe(true);
    // Wreck 3 is out of view, the others in view.
    pileup.sweep(0.5, (x) => Math.abs(x - 60) > 5);
    const next = pileup.throwCar(
      laneCar(99, 0, 50).car,
      { x: 0, z: 50, heading: 0 },
      sideHit(0, 50, 20),
    );
    expect(next).toBeDefined();
    expect(pileup.has(3)).toBe(false);
    expect(pileup.wrecks).toHaveLength(MAX_WRECKS);
  });

  it("does not give up a wreck that was hit less than KEEP_HIT_SECONDS ago", () => {
    const pileup = createPileup(flat, undefined, 1);
    pileup.throwCar(laneCar(1, 0, 0).car, { x: 0, z: 0, heading: 0 }, sideHit(0, 0, 10));
    for (let t = 0; t < 50; t++) pileup.step([]);
    expect(pileup.wrecks[0]?.body.resting).toBe(true);
    const third = () =>
      pileup.throwCar(laneCar(3, 0, 50).car, { x: 0, z: 50, heading: 0 }, sideHit(0, 50, 10));
    pileup.sweep(0.1, () => false);
    expect(third()).toBeUndefined();
    for (let t = 0; t < (KEEP_HIT_SECONDS - 50 * FLIGHT_STEP) / FLIGHT_STEP + 1; t++)
      pileup.step([]);
    expect(third()).toBeDefined();
    expect(pileup.wrecks.map(({ id }) => id)).toEqual([3]);
  });

  /** A full pile-up: cars at x = 20, 40 ... that have come to rest long ago. */
  function full(most: number, holds?: (id: number) => boolean) {
    const pileup = createPileup(flat, undefined, most, holds);
    const add = (id: number) =>
      pileup.throwCar(
        laneCar(id, id * 20, 0).car,
        { x: id * 20, z: 0, heading: 0 },
        sideHit(id * 20, 0, 10),
      );
    for (let id = 1; id <= most; id++) add(id);
    for (let t = 0; t < 120; t++) pileup.step([]);
    return { pileup, add, ids: () => pileup.wrecks.map(({ id }) => id) };
  }

  it("never gives up a wreck in view, nor one whose driver is outside (REQ-088)", () => {
    let outside = 0;
    const { pileup, add, ids } = full(3, (id) => id === outside);
    // Nobody has looked yet, so each of them may be in view.
    expect(pileup.wreckRoom()).toBe(false);
    pileup.sweep(0.1, () => true);
    expect(pileup.wreckRoom()).toBe(false);
    expect(add(9)).toBeUndefined();
    // Wreck 2 gets out of view, but its driver stands beside it.
    pileup.sweep(0.1, (x) => Math.abs(x - 40) > 5);
    outside = 2;
    expect(pileup.wreckRoom()).toBe(false);
    expect(add(9)).toBeUndefined();
    outside = 0;
    expect(pileup.wreckRoom()).toBe(true);
    // To ask takes nothing away.
    expect(ids()).toEqual([1, 2, 3]);
    expect(add(9)).toBeDefined();
    expect(ids()).toEqual([1, 3, 9]);
    expect(createPileup(flat, undefined, 1).wreckRoom()).toBe(true);
  });

  it("takes a police car in any case, and asks for room again after it (REQ-082, REQ-088)", () => {
    const { pileup, add, ids } = full(2);
    pileup.sweep(0.1, () => true);
    pileup.take(laneCar(-1, 0, 50).car, { x: 0, z: 50, heading: 0 });
    expect(ids()).toEqual([1, 2, -1]);
    // One place too many is taken: one wreck out of view is not enough for the next car.
    pileup.sweep(0.1, (x) => x !== pileup.wrecks[0]?.body.x);
    expect(pileup.wreckRoom()).toBe(false);
    expect(add(9)).toBeUndefined();
    pileup.sweep(0.1, (x) => x < 1);
    expect(pileup.wreckRoom()).toBe(true);
    pileup.take(laneCar(-2, 0, 90).car, { x: 0, z: 90, heading: 0 });
    expect(ids()).toEqual([-1, -2]);
  });

  it("tows no wreck that somebody still needs (REQ-088)", () => {
    const { pileup } = full(2);
    const hidden = () => false;
    expect(pileup.sweep(UNSEEN_SECONDS + 0.5, hidden, (id) => id === 2)).toEqual([1]);
    // Its time out of view begins only now.
    expect(pileup.sweep(UNSEEN_SECONDS - 0.1, hidden)).toEqual([]);
    expect(pileup.sweep(0.2, hidden)).toEqual([2]);
  });

  it("pushes a wreck again when it is hit again", () => {
    const events: WreckEvent[] = [];
    const pileup = createPileup(flat, (event) => events.push(event));
    pileup.throwCar(laneCar(1, 0, 0).car, { x: 0, z: 0, heading: 0 }, sideHit(0, 0, 10));
    for (let t = 0; t < 60; t++) pileup.step([]);
    const wreck = pileup.wrecks[0];
    if (!wreck) throw new Error("no wreck");
    expect(wreck.body.resting).toBe(true);
    const { kick } = pileup.push(wreck, sideHit(wreck.body.x, wreck.body.z, 40));
    expect(kick[0]).toBeCloseTo(-SHARE * (40 / 3.6), 2);
    expect(wreck.body.pressed).toBe(0);
    expect(wreck.body.resting).toBe(false);
    expect(events.at(-1)?.kind).toBe("hit");
    // A touch that is no new crash pushes it without a report.
    const count = events.length;
    const at = () => sideHit(wreck.body.x, wreck.body.z, 60);
    expect(pileup.push(wreck, at(), false).closing).toBeGreaterThan(0);
    expect(events).toHaveLength(count);
    // It rolls easily while a vehicle presses it, but not when the vehicle falls back (REQ-068).
    expect(wreck.body.pressed).toBe(0.25);
    wreck.body.pressed = 0;
    const back = { ...at(), vx: -20 };
    expect(pileup.push(wreck, back, false)).toEqual({ closing: 0, kick: [0, 0] });
    expect(wreck.body.pressed).toBe(0);
  });

  it("comes to rest while a vehicle leans on it without throttle (REQ-068)", () => {
    const pileup = createPileup(flat);
    pileup.throwCar(laneCar(1, 0, 0).car, { x: 0, z: 0, heading: 0 }, sideHit(0, 0, 10));
    const [wreck] = pileup.wrecks;
    if (!wreck) throw new Error("no wreck");
    /** It touches in each step, this much (m/s) faster than the car. */
    const touch = (faster: number, seconds: number) => {
      for (let t = 0; t < seconds; t += FLIGHT_STEP) {
        const { x, z, vx } = wreck.body;
        pileup.push(wreck, { ...sideHit(x, z, 0), vx: vx + faster }, false);
        pileup.step([]);
      }
    };
    touch(0.01, 3);
    expect(wreck.body).toMatchObject({ resting: true, pressed: 0 });
    touch(0.05, 3);
    expect(wreck.body.resting).toBe(false);
    expect(wreck.body.pressed).toBeGreaterThan(0);
  });

  it("reports landings and wall hits with the direction of their dent", () => {
    const events: WreckEvent[] = [];
    const wall: FlightWorld = {
      groundAt: () => 0,
      wall: (_from, to) => (to.x > 3 ? { x: 3, z: to.z, normal: [-1, 0] } : undefined),
    };
    const pileup = createPileup(wall, (event) => events.push(event));
    pileup.throwCar(laneCar(1, 0, 0).car, { x: 0, z: 0, heading: 0 }, sideHit(0, 0, 80));
    for (let t = 0; t < 240; t++) pileup.step([]);
    expect(events.find(({ kind }) => kind === "wall")?.dent).toEqual([-1, 0, 0]);
    expect(events.find(({ kind }) => kind === "ground")?.dent).toEqual([0, 1, 0]);
  });

  it("knocks a standing traffic car away in a chain hit and slows down itself", () => {
    const pileup = createPileup(flat);
    // Rear-ended at 60 km/h, it rolls on towards a car that stands 7 m ahead.
    pileup.throwCar(laneCar(1, 0, 0).car, { x: 0, z: 0, heading: 0 }, rearHit(0, 0, 60));
    const target = laneCar(2, 0, 7);
    const first = pileup.wrecks[0];
    if (!first) throw new Error("no wreck");
    const speed = () => Math.hypot(first.body.vx, first.body.vz);
    let hit: number[] = [];
    let before = 0;
    for (let t = 0; t < 60 && hit.length === 0; t++) {
      before = speed();
      hit = pileup.step([target, target]);
    }
    expect(hit).toEqual([2]);
    const second = pileup.wrecks.find(({ id }) => id === 2);
    expect(second?.body.vz).toBeGreaterThan(3);
    expect(speed()).toBeLessThan(before / 2);
    // The new wreck is not hit a second time by the same car.
    expect(pileup.step([target])).toEqual([]);
    expect(pileup.wrecks.map(({ id }) => id)).toEqual([1, 2]);
  });

  it("separates overlapping cars without a chain hit when they are moving apart", () => {
    const pileup = createPileup(flat);
    const launch = pileup.throwCar(
      laneCar(1, 0, 0).car,
      { x: 0, z: 0, heading: 0 },
      rearHit(0, 0, 40),
    );
    if (!launch) throw new Error("no wreck");
    launch.wreck.body.y += 0.1;
    const target = laneCar(2, 0, 0.5 - shape.length);
    expect(pileup.step([target])).toEqual([]);
    expect(pileup.wrecks.map(({ id }) => id)).toEqual([1]);
    expect(launch.wreck.body.z).toBeCloseTo(0.5, 12);
    expect(launch.wreck.body.vz).toBeCloseTo(SHARE * (40 / 3.6), 12);
  });

  it("bounces off a traffic car it cannot throw when every wreck is taken", () => {
    const pileup = createPileup(flat, undefined, 1);
    pileup.throwCar(laneCar(1, 0, 0).car, { x: 0, z: 0, heading: 0 }, sideHit(0, 0, 40));
    const first = pileup.wrecks[0];
    if (!first) throw new Error("no wreck");
    let hit: number[] = [];
    let crossed = false;
    for (let t = 0; t < 120; t++) {
      hit = [...hit, ...pileup.step([laneCar(2, 4, 0)])];
      crossed ||= first.body.x > 4 - shape.width;
    }
    expect(hit).toEqual([]);
    expect(crossed).toBe(false);
    expect(pileup.wrecks).toHaveLength(1);
  });

  it("flies over a traffic car when it is higher than the car", () => {
    const pileup = createPileup(flat);
    pileup.throwCar(laneCar(1, 0, 0).car, { x: 0, z: 0, heading: 0 }, sideHit(0, 0, 10));
    const wreck = pileup.wrecks[0];
    if (!wreck) throw new Error("no wreck");
    wreck.body.y = CLEARS_CARS + wreck.body.halfHeight + 0.5;
    expect(bottomHeight(wreck.body, flat.groundAt)).toBeGreaterThan(CLEARS_CARS);
    expect(pileup.step([laneCar(2, 0.5, 0)])).toEqual([]);
    expect(pileup.boxes()[0]?.low).toBe(false);
  });

  it("flies at 1.6 m over a small car and into a delivery van (REQ-077)", () => {
    const knocked = (variant: number) => {
      const pileup = createPileup(flat);
      pileup.throwCar(laneCar(1, 0, 0).car, { x: 0, z: 0, heading: 0 }, sideHit(0, 0, 10));
      const { body } = pileup.wrecks[0] as Wreck;
      Object.assign(body, { y: 1.6 + body.halfHeight, wx: 0, wy: 0, wz: 0 });
      const { car, box } = laneCar(2, 1.5, 0);
      return pileup.step([{ car: { ...car, variant }, box }]);
    };
    const named = (name: string) => CAR_SHAPES.findIndex((one) => one.name === name);
    expect(knocked(named("small car"))).toEqual([]);
    expect(knocked(named("delivery van"))).toEqual([2]);
  });

  it("knows how high a wreck is as it lies, and flies over another only above that (REQ-077)", () => {
    const pileup = createPileup(flat);
    for (const [id, variant] of [
      [1, 1],
      [2, 6],
    ] as const)
      pileup.throwCar(
        { ...laneCar(id, 0, 0).car, variant },
        { x: 0, z: 9 * id, heading: 0 },
        {
          ...sideHit(0, 9 * id, 3),
        },
      );
    const [saloon, van] = pileup.wrecks as [Wreck, Wreck];
    expect(pileup.boxes().map(({ height }) => height)).toEqual([1.42, 2.25]);
    van.body.face = "side";
    expect(wreckHeight(van)).toBe(1.9);
    van.body.face = "roof";
    expect(wreckHeight(van)).toBe(2.25);
    van.press = flatPress(6);
    expect(wreckHeight(van)).toBeLessThan(FLAT_HEIGHT);
    expect(pileup.boxes().map(({ flat }) => flat)).toEqual([false, true]);
    delete van.press;
    van.body.face = "wheels";
    /** The saloon comes over the van, or the other way round; true when they touch. */
    const touch = (above: Wreck, below: Wreck, high: number) => {
      const upright = { qx: 0, qy: 0, qz: 0, qw: 1 };
      const still = { vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, x: 0, z: 0, ...upright };
      Object.assign(below.body, still, { y: below.body.halfHeight });
      Object.assign(above.body, still, { x: 0.5, y: high + above.body.halfHeight });
      const { x } = below.body;
      pileup.step([]);
      return Math.abs(below.body.x - x) > 0.01;
    };
    expect(touch(saloon, van, 1.6)).toBe(true);
    expect(touch(saloon, van, 2.3)).toBe(false);
    expect(touch(van, saloon, 1.6)).toBe(false);
    expect(touch(van, saloon, 1.3)).toBe(true);
  });

  it("shares the push with a resting wreck it runs into", () => {
    const pileup = createPileup(flat);
    pileup.throwCar(laneCar(1, 0, 9).car, { x: 0, z: 9, heading: 0 }, sideHit(0, 9, 5));
    for (let t = 0; t < 60; t++) pileup.step([]);
    const resting = pileup.wrecks[0];
    const before = resting?.body.z ?? 0;
    pileup.throwCar(laneCar(2, 0, 0).car, { x: 0, z: 0, heading: 0 }, rearHit(0, 0, 60));
    expect(resting?.body.resting).toBe(true);
    for (let t = 0; t < 90; t++) pileup.step([]);
    expect(resting?.body.z).toBeGreaterThan(before + 0.5);
    const [a, b] = pileup.boxes();
    expect(Math.abs((a?.z ?? 0) - (b?.z ?? 0))).toBeGreaterThan(shape.length - 0.05);
  });

  it("takes a resting wreck away after UNSEEN_SECONDS out of view, not before", () => {
    const pileup = createPileup(flat);
    pileup.throwCar(laneCar(1, 0, 0).car, { x: 0, z: 0, heading: 0 }, sideHit(0, 0, 10));
    const hidden = () => false;
    // While it moves it stays, even out of view.
    expect(pileup.sweep(UNSEEN_SECONDS + 0.5, hidden)).toEqual([]);
    for (let t = 0; t < MAX_FLIGHT_SECONDS / FLIGHT_STEP && !pileup.wrecks[0]?.body.resting; t++) {
      pileup.step([]);
    }
    expect(pileup.sweep(0.1, () => true)).toEqual([]);
    expect(pileup.sweep(UNSEEN_SECONDS - 0.1, hidden)).toEqual([]);
    expect(pileup.sweep(0.2, hidden)).toEqual([1]);
    expect(pileup.wrecks).toEqual([]);
  });

  it("a car that a tank has pressed slides on its wheels, however hard it is hit (REQ-082)", () => {
    for (const kmh of [70, 100, 140]) {
      const pileup = createPileup(flat);
      pileup.throwCar(laneCar(1, 0, 0).car, { x: 0, z: 0, heading: 0 }, sideHit(0, 0, 0));
      const [wreck] = pileup.wrecks;
      if (!wreck) throw new Error("no wreck");
      wreck.press = flatPress(1);
      pileup.push(wreck, sideHit(0, 0.3, kmh));
      let highest = 0;
      for (let t = 0; t < MAX_FLIGHT_SECONDS / FLIGHT_STEP && !wreck.body.resting; t++) {
        pileup.step([]);
        highest = Math.max(highest, bottomHeight(wreck.body, flat.groundAt));
      }
      expect(wreck.body).toMatchObject({ resting: true, face: "wheels" });
      expect(wreck.body.x).toBeGreaterThan(5);
      expect(highest).toBeLessThan(0.1);
    }
  });

  it("a flat car slides under a traffic car and other wrecks and moves none of them (REQ-082)", () => {
    const slide = (flatOne: boolean) => {
      const events: WreckEvent[] = [];
      const pileup = createPileup(flat, (event) => events.push(event));
      pileup.take(laneCar(1, 0, 0).car, { x: 0, z: 0, heading: 0 });
      pileup.take(laneCar(2, 0, -5).car, { x: 0, z: -5, heading: 0 });
      const [wreck, behind] = pileup.wrecks;
      if (!wreck || !behind) throw new Error("no wrecks");
      if (flatOne) wreck.press = flatPress(1);
      wreck.body.vz = 8;
      behind.body.resting = true;
      const thrown = Array.from({ length: 240 }, () => pileup.step([laneCar(3, 0, 5)])).flat();
      // The other wreck comes at it from behind.
      Object.assign(behind.body, { resting: false, vz: 12, time: 0 });
      const { x, z } = wreck.body;
      for (let t = 0; t < 120; t++) pileup.step([]);
      const moved = Math.hypot(wreck.body.x - x, wreck.body.z - z);
      return { thrown, moved, hits: events.filter(({ kind }) => kind !== "ground").length };
    };
    expect(slide(true)).toEqual({ thrown: [], moved: expect.closeTo(0, 1) as number, hits: 0 });
    expect(slide(false).thrown).toEqual([3]);
  });

  it("gives each wreck's footprint and velocity", () => {
    const pileup = createPileup(flat);
    pileup.throwCar(
      laneCar(4, 2, 3, Math.PI / 2).car,
      { x: 2, z: 3, heading: Math.PI / 2 },
      hitAt([2, 3 - shape.width / 2], [0, -1], 20),
    );
    const [box] = pileup.boxes();
    expect(box).toMatchObject({ id: 4, x: 2, z: 3, low: true, speed: 0 });
    expect(box?.heading).toBeCloseTo(Math.PI / 2, 12);
    expect(box?.vz).toBeCloseTo(SHARE * (20 / 3.6), 12);
    expect(box?.halfLength).toBeCloseTo(shape.length / 2, 12);
    pileup.remove(4);
    expect(pileup.boxes()).toEqual([]);
  });
});

it("uses the first car shape for an unknown variant in the physics wreck", () => {
  const pileup = createPileup(flat);
  const pose = { x: 3, z: 4, heading: 0 };
  const push = sideHit(3, 4, 30);
  const car = laneCar(7, 3, 4).car;
  const unknown = pileup.throwCar({ ...car, variant: -1 }, pose, push);
  const first = pileup.throwCar({ ...car, id: 8, variant: 0 }, pose, push);
  expect(first?.wreck.body.halfLength).toBe(CAR_SHAPES[0].length / 2);
  expect(unknown?.wreck.variant).toBe(-1);
  expect(unknown?.wreck.body).toEqual(first?.wreck.body);
  // The hitter is as heavy as a saloon, the first shape weighs 1200 kg.
  expect(unknown?.kick[0]).toBeCloseTo((-1.15 * 1200 * (30 / 3.6)) / 2700, 12);
});

it("pushes two overlapping cars apart, but does not slow them when they already part", () => {
  const pileup = createPileup(flat);
  const right = { x: shape.width - 0.2, z: 0, heading: 0 };
  pileup.throwCar(
    laneCar(1, 0, 0).car,
    { x: 0, z: 0, heading: 0 },
    hitAt([shape.width / 2, 0], [1, 0], 8 * 3.6),
  );
  pileup.throwCar(laneCar(2, right.x, 0).car, right, sideHit(right.x, 0, 8 * 3.6));
  const [a, b] = pileup.wrecks;
  if (!a || !b) throw new Error("no wrecks");
  expect([Math.sign(a.body.vx), Math.sign(b.body.vx)]).toEqual([-1, 1]);
  const alone = createPileup(flat);
  alone.throwCar(laneCar(2, right.x, 0).car, right, sideHit(right.x, 0, 8 * 3.6));
  pileup.step([]);
  alone.step([]);
  expect(b.body.x - a.body.x).toBeGreaterThanOrEqual(shape.width - 1e-9);
  expect(b.body.vx).toBeCloseTo(alone.wrecks[0]?.body.vx ?? 0, 9);
});
