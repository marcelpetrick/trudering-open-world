// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: red cars, buggies and school buses come among the new cars of the traffic once their bodies
// are there, and the bus only where it can drive on.
import { describe, expect, it } from "vitest";
import {
  ALL_SHAPES,
  BOX_VAN,
  BUGGY,
  BUS,
  CAR_MIX,
  HIGH_VAN,
  RED_CAR,
  TINY_CAR,
} from "../../../src/cars/carShapes";
import { TRAFFIC_SHARE, trafficShares } from "../../../src/npc/graph";
import { createNpcSimulation, type Guest, type NpcView } from "../../../src/npc/simulation";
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

const VANS: readonly number[] = [HIGH_VAN, BOX_VAN];
const LATE = [...VANS, RED_CAR, BUGGY, BUS];

function streets({ kinds = LATE, ways = EVERY, seed = 1 }: Scene = {}) {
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
  it("has four red cars, four buggies, one bus and one van of each larger size in 48 cars, about", () => {
    const cars = newCars(400);
    expect(cars.length).toBeGreaterThan(7000);
    const share = (kind: number) => (24 * count(cars, kind)) / cars.length;
    expect(share(RED_CAR)).toBeGreaterThan(1.6);
    expect(share(RED_CAR)).toBeLessThan(2.4);
    expect(share(BUGGY)).toBeGreaterThan(1.6);
    expect(share(BUGGY)).toBeLessThan(2.4);
    for (const kind of [BUS, HIGH_VAN, BOX_VAN]) {
      expect(share(kind)).toBeGreaterThan(0.35);
      expect(share(kind)).toBeLessThan(0.65);
    }
    expect(new Set(cars.filter(({ variant }) => variant === RED_CAR).map((c) => c.paint))).toEqual(
      new Set([0xb8142c]),
    );
  });

  it("has only those whose body is there, and the other cars stay the same", () => {
    const before = newCars(20, { kinds: [] });
    expect(before.every(({ variant }) => CAR_MIX.includes(variant))).toBe(true);
    const red = newCars(20, { kinds: [RED_CAR] });
    expect(count(red, RED_CAR)).toBeGreaterThan(5);
    expect(count(red, BUGGY) + count(red, BUS)).toBe(0);
    const others = red.filter(({ variant }) => variant !== RED_CAR);
    const place = ({ id, lane, variant, paint }: TrafficCar) => [id, lane, variant, paint].join();
    const known = new Set(before.map(place));
    expect(others.every((car) => known.has(place(car)))).toBe(true);
  });
});

describe("REQ-026 the shares of the types in the traffic", () => {
  it("are more than half hatchbacks, saloons, estates and red cars, a tenth tiny cars, and few vans", () => {
    const cars = [1, 2, 3].flatMap((seed) => newCars(120, { seed }));
    const percent = (...kinds: readonly number[]) =>
      (100 * kinds.reduce((sum, kind) => sum + count(cars, kind), 0)) / cars.length;
    const [HATCHBACK, SALOON, ESTATE, VAN, DELIVERY] = [0, 1, 2, 3, 6];
    const regular = percent(HATCHBACK, SALOON, ESTATE, RED_CAR);
    expect(regular).toBeGreaterThan(48);
    expect(regular).toBeLessThan(57);
    const tiny = percent(TINY_CAR);
    expect(tiny).toBeGreaterThan(8);
    expect(tiny).toBeLessThan(12);
    // Half of what it was in v0.42.0: 21 %, with the bus.
    const large = percent(VAN, DELIVERY, HIGH_VAN, BOX_VAN, BUS);
    expect(large).toBeGreaterThan(8);
    expect(large).toBeLessThan(13);
  });
});

describe("REQ-103 the larger vans among the new cars", () => {
  it("come on side streets too, clear of both ends of their lane, and more than two", () => {
    const all = newCars(150).filter(({ variant }) => VANS.includes(variant));
    const onMain = all.filter(({ lane }) => shares[lane] === TRAFFIC_SHARE.main).length;
    expect(onMain).toBeGreaterThan(5);
    expect(all.length - onMain).toBeGreaterThan(5);
    for (const { lane, s, variant } of all) {
      const half = (ALL_SHAPES[variant]?.length ?? NaN) / 2;
      expect(s).toBeGreaterThanOrEqual(half + 1);
      // 0.3 s on its way at most.
      expect((graph.lanes[lane]?.length ?? 0) - s).toBeGreaterThan(half + 9);
    }
    const npc = streets();
    const sent = [0, 0, 0].map(() => npc.send(BOX_VAN, { x: 0, z: 0 }));
    expect(sent.every((id) => id !== undefined)).toBe(true);
  });

  it("have ways of their own: those of the bus do not count for them", () => {
    const main = [...EVERY].filter((at) => shares[at] === TRAFFIC_SHARE.main);
    const [few, own] = [new Set(main.slice(0, 12)), new Set(main.slice(12, 24))];
    const npc = streets({ kinds: [] });
    npc.admit(BUS, few);
    npc.admit(BOX_VAN, own);
    const came = { [BUS]: 0, [BOX_VAN]: 0 };
    for (let i = 0; i < 150; i++) {
      npc.step(0.3, alone({ x: 0, z: 0 }));
      for (const { variant, lane } of npc.cars) {
        if (variant !== BUS && variant !== BOX_VAN) continue;
        came[variant as 10] += 1;
        expect(variant === BUS ? few : own).toContain(lane);
      }
      npc.step(0.3, alone(far));
    }
    expect(came[BUS]).toBeGreaterThan(5);
    expect(came[BOX_VAN]).toBeGreaterThan(5);
    // Without its lanes a van does not come.
    expect(count(newCars(40, { ways: new Set() }), BOX_VAN)).toBe(0);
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

describe("REQ-103 a new long vehicle and the view of the players", () => {
  const LONG = [HIGH_VAN, BOX_VAN, BUS];
  /** Between two checks for new cars, and so short that no car has moved when the test looks. */
  const [WAIT, MOMENT] = [0.25, 1e-6];
  const half = (type: number) => (ALL_SHAPES[type]?.length ?? NaN) / 2;
  type Sees = NonNullable<ViewOfOne["canSeeCar"]>;

  /** The types that come one by one into streets with cars in them. */
  function topUp(canSeeCar: Sees) {
    const came = new Set<number>();
    for (let seed = 1; seed <= 5; seed++) {
      const npc = streets({ kinds: [], seed });
      npc.want({ people: 0, cars: 4 }, true);
      npc.step(MOMENT, alone({ x: 0, z: 0 }));
      for (const type of LONG) npc.admit(type, EVERY);
      const known = new Set(npc.cars.map(({ id }) => id));
      expect(known.size).toBe(4);
      npc.want({ people: 0, cars: 24 }, true);
      for (let i = 0; i < 20; i++) {
        npc.step(WAIT, alone({ x: 0, z: 0, canSeeCar }));
        for (const { id, variant } of npc.cars) if (!known.has(id)) came.add(variant);
      }
    }
    return LONG.filter((type) => came.has(type));
  }

  it("comes only where its own length is out of view", () => {
    expect(topUp(() => false)).toEqual(LONG);
    // The middle of each place is out of view, and one end of whatever is as long as this is not.
    const from = (least: number) => topUp((_x, _z, long = 0) => long >= least);
    expect(from(half(HIGH_VAN))).toEqual([]);
    expect(from(half(BOX_VAN))).toEqual([HIGH_VAN]);
    expect(from(half(BUS))).toEqual([HIGH_VAN, BOX_VAN]);
  });

  it("may be in view when the streets of a player fill at once, but not in those of another", () => {
    const [red, blue] = [
      { who: ONE, x: -30, z: 0 },
      { who: { id: 1 }, x: 30, z: 0 },
    ];
    /** Where (x) the long ones are that come at once, while an end of each is in view everywhere. */
    const first = (players: NpcView["players"]) => {
      const all: number[] = [];
      for (let seed = 1; seed <= 12; seed++) {
        const npc = streets({ kinds: LONG, seed });
        npc.step(MOMENT, { players, canSeeCar: (_x, _z, long = 0) => long > 0 });
        const long = npc.cars.filter(({ variant }) => LONG.includes(variant));
        all.push(...long.map((car) => carPose(graph, car).x));
      }
      return all;
    };
    // Alone, a player gets them on both sides.
    const [least, most] = [Math.min(...first([red])), Math.max(...first([red]))];
    expect([least < 0, most > 0]).toEqual([true, true]);
    // The streets fill for red first. Those that are nearer to blue are not empty for blue then.
    const both = first([red, blue]);
    expect(both.length).toBeGreaterThan(5);
    expect(Math.max(...both)).toBeLessThanOrEqual(0);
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
