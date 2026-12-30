// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: red cars, buggies and school buses come among the new cars of the traffic once their bodies
// are there, and the bus only where it can drive on.
import { describe, expect, it } from "vitest";
import { BUGGY, BUS, CAR_SHAPES, RED_CAR, isMenuType } from "../../../src/cars/carShapes";
import { TRAFFIC_SHARE, trafficShares } from "../../../src/npc/graph";
import { createNpcSimulation, type Guest } from "../../../src/npc/simulation";
import type { Ring } from "../../../src/npc/spawn";
import { carPose, type TrafficCar } from "../../../src/npc/traffic";
import { ONE, alone, type ViewOfOne } from "./alone";
import { hitAt, straight, town } from "./fixtures";

const graph = town();
const shares = trafficShares(graph);
const EVERY = new Set(graph.lanes.keys());
const NOBODY: Ring = { min: 0, max: 1, despawn: 200, target: 0 };
const RING: Ring = { min: 60, max: 400, despawn: 420, target: 24 };
const far = { x: 5000, z: 5000 };

interface Scene {
  readonly kinds?: readonly number[];
  readonly ways?: ReadonlySet<number>;
  readonly seed?: number;
  readonly guests?: readonly Guest[];
}

function streets({ kinds = [RED_CAR, BUGGY, BUS], ways = EVERY, seed = 1 }: Scene = {}) {
  const npc = createNpcSimulation(graph, { seed, carRing: RING, pedestrianRing: NOBODY });
  for (const kind of kinds) npc.admit(kind, ways);
  return npc;
}
/** All cars that come when the streets fill again and again. */
function newCars(rounds: number, scene: Scene = {}) {
  const npc = streets(scene);
  const all: TrafficCar[] = [];
  for (let i = 0; i < rounds; i++) {
    npc.step(0.3, alone({ x: 0, z: 0, guests: scene.guests }));
    all.push(...npc.cars.map((car) => ({ ...car })));
    npc.step(0.3, alone(far));
    expect(npc.cars).toHaveLength(0);
  }
  return all;
}
const count = (cars: readonly TrafficCar[], kind: number) =>
  cars.filter(({ variant }) => variant === kind).length;

describe("REQ-103 the mix of the traffic", () => {
  it("has two red cars, two buggies and one bus in 24 cars, about", () => {
    const cars = newCars(200);
    expect(cars.length).toBeGreaterThan(3500);
    const share = (kind: number) => (24 * count(cars, kind)) / cars.length;
    expect(share(RED_CAR)).toBeGreaterThan(1.6);
    expect(share(RED_CAR)).toBeLessThan(2.4);
    expect(share(BUGGY)).toBeGreaterThan(1.6);
    expect(share(BUGGY)).toBeLessThan(2.4);
    expect(share(BUS)).toBeGreaterThan(0.7);
    expect(share(BUS)).toBeLessThan(1.3);
    expect(new Set(cars.filter(({ variant }) => variant === RED_CAR).map((c) => c.paint))).toEqual(
      new Set([0xb8142c]),
    );
  });

  it("has only those whose body is there, and the other cars stay the same", () => {
    const before = newCars(20, { kinds: [] });
    expect(before.some(({ variant }) => isMenuType(variant))).toBe(false);
    expect(Math.max(...before.map(({ variant }) => variant))).toBeLessThan(CAR_SHAPES.length);
    const red = newCars(20, { kinds: [RED_CAR] });
    expect(count(red, RED_CAR)).toBeGreaterThan(5);
    expect(count(red, BUGGY) + count(red, BUS)).toBe(0);
    const others = red.filter(({ variant }) => variant !== RED_CAR);
    const place = ({ id, lane, variant, paint }: TrafficCar) => [id, lane, variant, paint].join();
    const known = new Set(before.map(place));
    expect(others.every((car) => known.has(place(car)))).toBe(true);
  });
});

describe("REQ-103 the bus among the new cars", () => {
  it("comes on a main street only, clear of both ends of its lane", () => {
    const buses = newCars(120).filter(({ variant }) => variant === BUS);
    expect(buses.length).toBeGreaterThan(40);
    for (const { lane, s } of buses) {
      expect(shares[lane]).toBe(TRAFFIC_SHARE.main);
      // 0.3 s on its way at most.
      expect(s).toBeGreaterThanOrEqual(6);
      expect((graph.lanes[lane]?.length ?? 0) - s).toBeGreaterThan(15);
    }
  });

  it("comes only on the lanes from which it finds a way, and keeps to them", () => {
    const main = [...EVERY].filter((at) => shares[at] === TRAFFIC_SHARE.main);
    const ways = new Set(main.slice(0, 12));
    const buses = newCars(150, { ways }).filter(({ variant }) => variant === BUS);
    expect(buses.length).toBeGreaterThan(10);
    for (const { lane, route } of buses)
      for (const at of [lane, ...route]) expect(ways).toContain(at);
    expect(count(newCars(60, { ways: new Set() }), BUS)).toBe(0);
  });

  it("is one of two at most, also when one of them is a wreck", () => {
    const npc = streets();
    const all = () => [...npc.cars, ...npc.wrecks];
    const two = () => all().filter(({ variant }) => variant === BUS).length;
    let most = 0;
    let thrown = false;
    const view: ViewOfOne = { x: 0, z: 0 };
    for (let i = 0; i < 400; i++) {
      npc.step(0.3, alone(view));
      most = Math.max(most, two());
      const bus = npc.cars.find(({ variant }) => variant === BUS);
      if (bus && !thrown) {
        const { x, z } = carPose(graph, bus);
        thrown = npc.throwCar(bus, 0, hitAt([x, z], [0, 1], 60), true, ONE) !== undefined;
      }
      // The others go, so that new ones come.
      for (const { id, variant } of [...npc.cars]) if (variant !== BUS) npc.removeCar(id);
    }
    expect(thrown).toBe(true);
    expect(most).toBe(2);
  });

  it("does not come where somebody stands beside its middle", () => {
    // One lane, and somebody 4 m before and behind each place for a car: no car is so long.
    const npc = (kinds: readonly number[]) => {
      const street = createNpcSimulation(straight(800), {
        ...{ seed: 1, carRing: RING, pedestrianRing: NOBODY },
      });
      for (const kind of kinds) street.admit(kind, new Set([0]));
      return street;
    };
    const guests = Array.from({ length: 108 }, (_, k): Guest => ({
      ...{ id: 7000 + k, x: 0, z: -(Math.floor(k / 2) * 15 + (k % 2 ? 4 : -4)), heading: 0 },
      ...{ pace: 0, phase: 0, look: 1, arm: 0 },
    }));
    const come = (people: readonly Guest[]) => {
      const street = npc([BUS]);
      let buses = 0;
      for (let i = 0; i < 60; i++) {
        street.step(0.3, alone({ x: 100, z: -400, guests: people }));
        buses += count(street.cars, BUS);
        street.step(0.3, alone(far));
      }
      return buses;
    };
    expect(come([])).toBeGreaterThan(2);
    expect(come(guests)).toBe(0);
  });
});

describe("REQ-103 a car that the browser tests send", () => {
  const main = (at: number) => shares[at] === TRAFFIC_SHARE.main;

  it("is of the type that they want, on a main street near the place, clear of the others", () => {
    const npc = streets();
    npc.step(0.3, alone({ x: 0, z: 0 }));
    for (const type of [1, RED_CAR, BUGGY, BUS]) {
      const id = npc.send(type, { x: 0, z: 0 });
      const sent = npc.states().cars.find((car) => car.id === id);
      const lane = npc.cars.find((car) => car.id === id)?.lane ?? NaN;
      expect([sent?.type, main(lane)]).toEqual([type, true]);
      for (const other of npc.states().cars)
        if (other.id !== id)
          expect(
            Math.hypot(other.x - (sent?.x ?? NaN), other.z - (sent?.z ?? NaN)),
          ).toBeGreaterThan(16);
    }
  });

  it("does not come without a place: no third bus, and no main street", () => {
    const npc = streets();
    const ids = [0, 0, 0].map(() => npc.send(BUS, { x: 0, z: 0 }));
    expect(ids.map((id) => id !== undefined)).toEqual([true, true, false]);
    expect(npc.cars).toHaveLength(2);
    const side = createNpcSimulation(straight(800, 30), {
      seed: 1,
      carRing: RING,
      pedestrianRing: NOBODY,
    });
    expect(side.send(1, { x: 0, z: 0 })).toBeUndefined();
  });
});
