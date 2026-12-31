// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: the school bus in the traffic: 10 m count in a queue, at a junction and on its way.
import { describe, expect, it } from "vitest";
import { BUS, RED_CAR } from "../../../src/cars/carShapes";
import { boxGap } from "../../../src/cars/collision";
import type { RoadGraph } from "../../../src/npc/graph";
import {
  boxAt,
  carPose,
  createCar,
  extendRoute,
  lightsOff,
  stepTraffic,
  type TrafficCar,
  type TrafficInput,
} from "../../../src/npc/traffic";
import { graphOf, junction, lane, straight } from "./fixtures";

const DT = 1 / 30;
const input = (change: Partial<TrafficInput> = {}): TrafficInput => ({
  ...{ obstacles: [], trafficLightState: lightsOff, pick: () => 0 },
  ...change,
});
const put = (graph: RoadGraph, id: number, variant: number, at: number, s: number, speed = 0) =>
  createCar(graph, { id, lane: at, s, speed, variant, paint: 0 }, () => 0);

function run(
  graph: RoadGraph,
  cars: TrafficCar[],
  seconds: number,
  watch: (cars: readonly TrafficCar[]) => void = () => undefined,
) {
  let live = cars;
  for (let step = 0; step < seconds / DT; step++) {
    live = stepTraffic(graph, live, DT, input());
    watch(live);
  }
  return live;
}
const only = ([car]: readonly TrafficCar[]) => {
  if (!car) throw new Error("the car left");
  return car;
};

describe("REQ-103 the bus on its lane", () => {
  it("queues with its real length, and others queue behind it", () => {
    const graph = straight(400);
    const queue = [
      { ...put(graph, 1, 0, 0, 200), stalled: 1e9 },
      put(graph, 2, BUS, 0, 150, 8),
      put(graph, 3, RED_CAR, 0, 120, 8),
    ];
    const [first, bus, last] = run(graph, queue, 40).map(({ s }) => s) as [number, number, number];
    const gaps = [first - 1.95 - (bus + 5), bus - 5 - (last + 2.05)];
    for (const gap of gaps) {
      expect(gap).toBeGreaterThan(1.8);
      expect(gap).toBeLessThan(3);
    }
  });

  it("keeps both axles on the lane in a bend, and no other car does", () => {
    const graph = junction();
    // Lane 0 leads east over the link 2; the corner is a square one here.
    const bent = graphOf([
      lane(
        [
          [0, 50],
          [0, 0],
        ],
        30,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [0, 0],
          [0.1, 0],
        ],
        30,
        [2],
        { j: 0 },
      ),
      lane(
        [
          [0.1, 0],
          [60, 0],
        ],
        30,
        [],
        { to: 1 },
      ),
    ]);
    const bus = put(bent, 1, BUS, 0, 49);
    // The front axle is 2.7 m ahead of the middle, so round the corner, and the rear one before it.
    const { heading } = carPose(bent, bus);
    expect(heading).toBeCloseTo(Math.atan2(1.7, -3.5), 6);
    expect(carPose(bent, put(bent, 2, 0, 0, 49)).heading).toBe(Math.PI);
    expect(carPose(graph, put(graph, 3, BUS, 0, 40)).heading).toBeCloseTo(Math.PI / 2, 9);
    // On the next lane its rear axle is still on the last one.
    const [moved] = run(bent, [{ ...bus, speed: 5 }], 0.4);
    expect(moved?.lane).toBe(2);
    expect(moved?.trail).toEqual([0, 1]);
    const pose = carPose(bent, moved as TrafficCar);
    expect(pose.heading).toBeGreaterThan(Math.PI / 2 + 0.2);
    const [gone] = run(bent, [moved as TrafficCar], 3);
    expect(gone?.trail).toEqual([]);
    expect(carPose(bent, gone as TrafficCar).heading).toBeCloseTo(Math.PI / 2, 9);
  });

  it.each([0, 0.5, 1, 2, 2.5, 4])("is at its place %s m after the start of a lane", (s) => {
    // After a crash it can join the traffic there, and no lane is behind it.
    const north = carPose(straight(400), put(straight(400), 1, BUS, 0, s));
    expect(north.x).toBeCloseTo(0, 9);
    expect(north.z).toBeCloseTo(-s, 9);
    expect(north.heading).toBeCloseTo(Math.PI, 9);
    const aslant = graphOf([
      lane(
        [
          [0, 0],
          [30, 40],
          [90, 40],
        ],
        30,
        [],
        { to: 0 },
      ),
    ]);
    const pose = carPose(aslant, put(aslant, 1, BUS, 0, s));
    expect(pose.x).toBeCloseTo(0.6 * s, 9);
    expect(pose.z).toBeCloseTo(0.8 * s, 9);
    expect(pose.heading).toBeCloseTo(Math.atan2(3, 4), 9);
  });

  it("turns less than a car while it moves aside, as its ends would swing far out", () => {
    const graph = straight(200);
    /** How far each one is turned after each step on its way to that side. */
    const turned = (variant: number, width: number) => {
      const item = { ...put(graph, 1, variant, 0, 50), speed: 2, pass: { width, until: 100 } };
      return Array.from({ length: 10 }, () => {
        stepTraffic(graph, [item], 1 / 30, {
          ...{ obstacles: [], trafficLightState: lightsOff, pick: () => 0 },
        });
        const { x, heading } = carPose(graph, item);
        expect(x).toBeCloseTo(-item.shift, 9);
        return Math.atan2(Math.sin(heading - Math.PI), Math.cos(heading - Math.PI));
      });
    };
    expect(Math.max(...turned(0, 3))).toBeCloseTo(0.35, 9);
    expect(Math.max(...turned(BUS, 3))).toBeCloseTo(0.12, 9);
    expect(Math.min(...turned(BUS, -3))).toBeCloseTo(-0.12, 9);
    // It turns little by little.
    expect(turned(0, 3).slice(0, 2)).toEqual([expect.closeTo(0.1, 9), expect.closeTo(0.2, 9)]);
  });
});

describe("REQ-103 the way of the bus", () => {
  /** Lane 0 forks into the links 1 and 2, which lead to the lanes 3 and 4. */
  const fork = graphOf(
    [
      [0, 0, 0, -20],
      [0, -20, 0, -30],
      [0, -20, 5, -30],
      [0, -30, 0, -200],
      [5, -30, 5, -200],
    ].map(([ax, az, bx, bz], i) =>
      lane(
        [
          [ax as number, az as number],
          [bx as number, bz as number],
        ],
        30,
        [[1, 2], [3], [4], [], []][i] as number[],
        i === 1 || i === 2 ? { j: 0 } : { to: 0 },
      ),
    ),
  );
  const routes = (variant: number, ways?: ReadonlySet<number>) =>
    [0, 1, 2, 3].map(
      (pick) =>
        createCar(
          fork,
          { id: 1, lane: 0, s: 5, speed: 0, variant, paint: 0 },
          (count) => Math.min(pick, count - 1),
          ways,
        ).route[0],
    );

  it("leads over the lanes that fit only; a car takes all of them", () => {
    const ways = new Set([0, 2, 4]);
    expect(routes(BUS, ways)).toEqual([2, 2, 2, 2]);
    expect(routes(RED_CAR, ways)).toEqual([1, 1, 2, 2]);
    expect(routes(BUS)).toEqual([1, 1, 2, 2]);
  });

  it("goes on anywhere from where no way fits, as after a crash", () => {
    expect(routes(BUS, new Set())).toEqual([1, 1, 2, 2]);
  });

  it("keeps to them while it drives", () => {
    const bus = createCar(
      fork,
      { id: 1, lane: 0, s: 5, speed: 0, variant: BUS, paint: 0 },
      () => 0,
      new Set([0, 2, 4]),
    );
    bus.route = [];
    const [moved] = stepTraffic(
      fork,
      [bus],
      DT,
      input({ longWays: new Map([[BUS, new Set([0, 2, 4])]]) }),
    );
    expect(moved?.route).toEqual([2, 4]);
    bus.route = [];
    extendRoute(fork, bus, () => 0);
    expect(bus.route).toEqual([1, 3]);
  });
});

describe("REQ-103 the bus at a junction", () => {
  it("holds the junction until its rear is out of it", () => {
    const graph = junction();
    const until = (variant: number) => {
      let released = -1;
      run(graph, [put(graph, 1, variant, 0, 85, 8)], 6, (cars) => {
        const [car] = cars;
        if (car?.lane === 4 && car.reserved === undefined && released < 0) released = car.s;
      });
      return released;
    };
    expect(until(RED_CAR)).toBeLessThan(0.6);
    expect(until(BUS)).toBeGreaterThan(5);
    expect(until(BUS)).toBeLessThan(6.5);
  });

  it("keeps a claim of the next junction once its rear is out", () => {
    const graph = junction();
    const bus = put(graph, 1, BUS, 4, 4, 8);
    Object.assign(bus, { trail: [2], reserved: 1 });
    const seen = new Set<number | undefined>();
    run(graph, [bus], 1, (cars) => seen.add(only(cars).reserved));
    expect([...seen]).toEqual([1]);
  });

  it("is seen by the car behind while its rear is still on the lane", () => {
    // The bus turns off to the right, and the car goes straight on.
    const graph = graphOf([
      lane(
        [
          [0, 100],
          [0, 5],
        ],
        50,
        [1, 2],
        { to: 0 },
      ),
      lane(
        [
          [0, 5],
          [0, -5],
        ],
        50,
        [3],
        { j: 0 },
      ),
      lane(
        [
          [0, 5],
          [0.7, 1.7],
          [2, 0.3],
          [5, 0],
        ],
        15,
        [4],
        { j: 0 },
      ),
      lane(
        [
          [0, -5],
          [0, -150],
        ],
        50,
        [],
        { to: 1 },
      ),
      lane(
        [
          [5, 0],
          [150, 0],
        ],
        15,
        [],
        { to: 2 },
      ),
    ]);
    const bus = put(graph, 1, BUS, 0, 88, 4);
    bus.route = [2, 4];
    const car = put(graph, 2, RED_CAR, 0, 74, 9);
    car.route = [1, 3];
    let closest = Infinity;
    const left = run(graph, [bus, car], 12, ([one, two]) => {
      if (!one || !two) return;
      const [a, b] = [one, two].map((each) => boxAt(each, carPose(graph, each)));
      closest = Math.min(closest, boxGap(a as never, b as never));
    });
    expect(closest).toBeGreaterThan(0.2);
    // And it drives on once the bus is out of its way.
    expect(left.find(({ id }) => id === 2)?.lane).toBe(3);
  });

  it("waits farther from the line than a car, and a car that gives way still sees it", () => {
    // Lane 0 gives way to lane 1. Its middle is 8.5 m from the line, its front 3.5 m.
    const graph = junction();
    const goes = (variant: number) => {
      const other = { ...put(graph, 1, variant, 1, 95 - 8.5), stalled: 1e9 };
      const [, car] = run(graph, [other, put(graph, 2, 0, 0, 70, 5)], 6);
      return car?.lane !== 0;
    };
    expect(goes(BUS)).toBe(false);
    expect(goes(0)).toBe(true);
  });

  it("needs more room beside another car than its width, as its ends swing out", () => {
    // Two ways straight on that are 3 m apart, at green.
    const graph = graphOf(
      [
        [0, 50, 0, 5],
        [0, 5, 0, -5],
        [0, -5, 0, -90],
        [-3, -50, -3, -5],
        [-3, -5, -3, 5],
        [-3, 5, -3, 90],
      ].map(([ax, az, bx, bz], i) =>
        lane(
          [
            [ax as number, az as number],
            [bx as number, bz as number],
          ],
          30,
          [[1], [2], [], [4], [5], []][i] as number[],
          i % 3 === 1 ? { j: 0 } : { to: i % 3 === 0 ? 0 : 1 },
        ),
      ),
    );
    const crosses = (variant: number) => {
      const other = { ...put(graph, 1, 0, 4, 5), stalled: 1e9 };
      const cars = [other, put(graph, 2, variant, 0, 20, 5)];
      let live = cars;
      for (let i = 0; i < 6 / DT; i++)
        live = stepTraffic(graph, live, DT, input({ trafficLightState: () => "green" }));
      return live[1]?.lane !== 0;
    };
    expect(crosses(0)).toBe(true);
    expect(crosses(BUS)).toBe(false);
  });
});
