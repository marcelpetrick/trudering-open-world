// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026 (A-340 to A-342): most cars are on main streets, and there they come from farther away.
import { describe, expect, it } from "vitest";
import { TRAFFIC_SHARE, trafficShares } from "../../../src/npc/graph";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { CAR_RING, PEDESTRIAN_RING, chooseSlot, trafficSlots } from "../../../src/npc/spawn";
import {
  carPose,
  createCar,
  stepTraffic,
  type TrafficCar,
  type TrafficInput,
} from "../../../src/npc/traffic";
import { alone } from "./alone";
import { NEAR_CARS, graphOf, lane, straight, town } from "./fixtures";

const { main, street, yard } = TRAFFIC_SHARE;

/**
 * A main street to the north. At its junction one link goes straight on, one turns right into a
 * side street, and one turns round to the other side of the main street.
 */
const crossing = () =>
  graphOf([
    lane(
      [
        [0, 0],
        [0, -100],
      ],
      50,
      [1, 2, 3],
      { to: 0 },
    ),
    lane(
      [
        [0, -100],
        [0, -110],
      ],
      50,
      [4],
      { j: 0 },
    ),
    lane(
      [
        [0, -100],
        [2, -104],
        [6, -105],
      ],
      20,
      [5],
      { j: 0 },
    ),
    lane(
      [
        [0, -100],
        [-3, -103],
        [-6, -100],
      ],
      15,
      [6],
      { j: 0 },
    ),
    lane(
      [
        [0, -110],
        [0, -400],
      ],
      50,
      [],
      { to: 1 },
    ),
    lane(
      [
        [6, -105],
        [300, -105],
      ],
      30,
      [],
      { to: 1 },
    ),
    lane(
      [
        [-6, -100],
        [-6, 0],
      ],
      50,
      [],
      { to: 1 },
    ),
    lane(
      [
        [0, 50],
        [100, 50],
      ],
      10,
      [],
      { to: 2 },
    ),
  ]);

describe("REQ-026 the share of the traffic of a street (A-340)", () => {
  it("follows its speed limit, a link has that of the street behind it, and few turn off", () => {
    expect([...trafficShares(crossing())]).toEqual([
      ...[main, main, street, street],
      ...[main, street, main, yard],
    ]);
  });

  it("decides which way a car takes: straight on far more often than off the main street", () => {
    const graph = crossing();
    const all = main + street + street;
    const ways = Array.from({ length: all }, (_, number) => {
      const start = { id: 1, lane: 0, s: 90, speed: 10, variant: 0, paint: 0 };
      const asked: number[] = [];
      const { route } = createCar(graph, start, (count) => {
        asked.push(count);
        return number;
      });
      expect(asked[0]).toBe(all);
      return route[0];
    });
    expect([1, 2, 3].map((way) => ways.filter((one) => one === way).length)).toEqual([
      ...[main, street, street],
    ]);
  });

  it("parts the places where cars appear", () => {
    const places = trafficSlots(crossing());
    expect([...new Set(places.main.map(({ ref }) => ref))]).toEqual([0, 4, 6]);
    expect(places.side.map(({ ref, share }) => [ref, share])).toContainEqual([7, yard]);
    expect(places.main[0]).toMatchObject({ ref: 0, at: 0, share: main });
    expect(Math.abs(places.main[0]?.heading ?? 0)).toBeCloseTo(Math.PI, 6);
  });

  it("weighs the places", () => {
    const slots = [1, 3].map((share, ref) => ({ ...{ x: 60 * ref, z: 0, ref, at: 0 }, share }));
    const chosen = [0, 1, 2, 3].map((number) => {
      const pick = (count: number) => (count === 4 ? number : -1);
      return chooseSlot(slots, 0, 0, pick, 1, ({ share }) => share)?.ref;
    });
    expect(chosen).toEqual([0, 1, 1, 1]);
  });
});

describe("REQ-026 the cars around a player in the town", () => {
  const graph = town();
  const shares = trafficShares(graph);
  /** The cars right after the start or a jump to this place, as [distance, metres ahead, share]. */
  const around = (x: number, z: number, speed = 0) => {
    const npc = createNpcSimulation(graph, {
      ...{ seed: 2, carRing: { ...CAR_RING, target: 40 } },
      pedestrianRing: { ...PEDESTRIAN_RING, target: 0 },
    });
    // To the east.
    npc.step(1 / 60, alone({ x, z, car: { x, z, heading: Math.PI / 2, speed } }));
    return npc.cars.map((car) => {
      const at = carPose(graph, car);
      return { away: Math.hypot(at.x - x, at.z - z), ahead: at.x - x, share: shares[car.lane] };
    });
  };
  const count = <T>(all: readonly T[], test: (one: T) => boolean) => all.filter(test).length;

  it("on a main street at least two thirds are on main streets, some beyond 200 m", () => {
    const cars = around(0, 0);
    expect(cars).toHaveLength(40);
    expect(count(cars, ({ share }) => share === main)).toBeGreaterThanOrEqual(26);
    expect(count(cars, ({ away }) => away > 200)).toBeGreaterThan(5);
    expect(Math.max(...cars.map(({ away }) => away))).toBeLessThan(391);
    expect(cars.every(({ away, share }) => away < 181 || share === main)).toBe(true);
  });

  it("in a side street they are as near as before", () => {
    const cars = around(0, 50);
    expect(cars.length).toBeGreaterThan(20);
    expect(Math.max(...cars.map(({ away }) => away))).toBeLessThan(181);
  });

  it("a fast driver meets more ahead than behind, and nobody far behind", () => {
    const cars = around(0, 0, 50 / 3.6);
    const ahead = count(cars, (car) => car.ahead > 0);
    expect(ahead).toBeGreaterThan(1.5 * (cars.length - ahead));
    expect(count(cars, (car) => car.ahead < 0 && car.away > 181)).toBe(0);
    // In reverse, the way back is ahead.
    const back = around(0, 0, -50 / 3.6);
    expect(count(back, (car) => car.ahead < 0)).toBeGreaterThan(back.length / 2);
  });
});

describe("REQ-091 a far car decides for several steps at once", () => {
  const input = (beat?: number): TrafficInput => ({
    ...{ obstacles: [], trafficLightState: () => "off", pick: () => 0 },
    ...(beat !== undefined && { beat: () => beat }),
  });
  const after = (beats: (number | undefined)[]) => {
    const graph = straight();
    const start = { id: 1, lane: 0, s: 0, speed: 5, variant: 0, paint: 0 };
    let cars = [createCar(graph, start, () => 0)];
    for (const beat of beats) cars = stepTraffic(graph, cars, 1 / 30, input(beat));
    return cars[0] ?? { s: -1, speed: -1 };
  };

  it("rolls on in between, and is as fast as after as many decisions", () => {
    expect(after([0])).toMatchObject({ speed: 5, s: 5 / 30 });
    const [own, usual] = [after([3, 0, 0]), after([undefined, undefined, undefined])];
    expect(own.speed).toBeCloseTo(usual.speed, 1);
    expect(own.speed).toBeGreaterThan(5.1);
    expect(own.s).toBeCloseTo(usual.s, 1);
  });

  it("leaves at the end of the road, too", () => {
    const graph = straight(50);
    const start = { id: 1, lane: 0, s: 49.9, speed: 9, variant: 0, paint: 0 };
    expect(stepTraffic(graph, [createCar(graph, start, () => 0)], 1 / 30, input(0))).toEqual([]);
  });
});

describe("REQ-091 which car decides less often", () => {
  const STEPS = 12;
  /** A lane of 200 m, a long link of a junction, and one more lane. */
  const long = () => {
    const part = (from: number, next: number[], end: { to: number } | { j: number }) =>
      lane(
        [
          [0, from],
          [0, from - 200],
        ],
        50,
        next,
        end,
      );
    return graphOf([part(0, [1], { to: 0 }), part(-200, [2], { j: 0 }), part(-400, [], { to: 1 })]);
  };
  /** In which of 12 steps a car decides that the player is `away` m beside. */
  function decides(away: number, change: Partial<TrafficCar> = {}) {
    const graph = long();
    const npc = createNpcSimulation(graph, {
      ...{ seed: 1, carRing: { ...NEAR_CARS, target: 1 } },
      pedestrianRing: { ...PEDESTRIAN_RING, target: 0 },
    });
    npc.step(1 / 30, alone({ x: 100, z: -50 }));
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    Object.assign(car, { lane: 0, s: 50, route: [1, 2] }, change);
    const { z } = carPose(graph, car);
    return Array.from({ length: STEPS }, () => {
      const before = car.speed;
      npc.step(1 / 30, alone({ x: away, z }));
      return car.speed !== before;
    });
  }
  const count = (steps: readonly boolean[]) => steps.filter(Boolean).length;

  it("one that is farther away than 100 m, in every third step", () => {
    expect(count(decides(99))).toBe(STEPS);
    const far = decides(101);
    expect(count(far)).toBe(STEPS / 3);
    expect(far.map((step, i) => step === far[i % 3])).not.toContain(false);
  });

  it("the cars take turns", () => {
    const first = [3, 4, 5].map((id) => decides(101, { id }).indexOf(true));
    expect(first.toSorted()).toEqual([0, 1, 2]);
  });

  it.each<[string, Partial<TrafficCar>]>([
    ["is on a junction", { lane: 1, route: [2] }],
    ["has claimed a junction", { reserved: 0 }],
    ["passes something", { pass: { width: 1, until: Infinity } }],
    ["is still beside the middle of its lane", { shift: 1 }],
  ])("not one that %s", (_, change) => {
    const cars = [3, 4, 5].map((id) => count(decides(101, { id, ...change })));
    expect(cars).toEqual([STEPS, STEPS, STEPS]);
  });
});
