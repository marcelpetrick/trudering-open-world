// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import type { RoadGraph } from "../../../src/npc/graph";
import { IDM } from "../../../src/npc/idm";
import {
  carPose,
  createCar,
  lightsOff,
  stepTraffic,
  type LightState,
  type Obstacle,
  type TrafficCar,
  type TrafficInput,
} from "../../../src/npc/traffic";
import { graphOf, junction, lane, straight } from "./fixtures";

const DT = 1 / 30;
type LaneEnd = { to: number } | { j: number };
const half = CAR_SHAPES[0].length / 2;

function input(change: Partial<TrafficInput> = {}): TrafficInput {
  return { obstacles: [], trafficLightState: lightsOff, pick: () => 0, ...change };
}

/** Steps the cars for the given time and calls watch after every step. */
function run(
  graph: RoadGraph,
  cars: TrafficCar[],
  seconds: number,
  given: TrafficInput = input(),
  watch: (cars: TrafficCar[], time: number) => void = () => undefined,
) {
  let live = cars;
  for (let step = 1; step <= Math.round(seconds / DT); step++) {
    live = stepTraffic(graph, live, DT, given);
    watch(live, step * DT);
  }
  return live;
}

function car(graph: RoadGraph, id: number, laneIndex: number, s: number, speed: number) {
  return createCar(graph, { id, lane: laneIndex, s, speed, variant: 0, paint: 0xffffff }, () => 0);
}

describe("traffic", () => {
  it("drives along its lane up to the speed limit", () => {
    const graph = straight(400, 50);
    const [moved] = run(graph, [car(graph, 1, 0, 0, 0)], 20);
    if (!moved) throw new Error("the car left");
    expect(moved.speed).toBeCloseTo(50 / 3.6, 1);
    // The lane runs north (-z): heading pi, x stays on the lane.
    const pose = carPose(graph, moved);
    expect([pose.x, pose.heading]).toEqual([0, Math.PI]);
    expect(pose.z).toBeCloseTo(-moved.s, 9);
  });

  it("stops behind a standing car at the minimum gap and never touches it", () => {
    const graph = straight(400, 50);
    const leader = { ...car(graph, 1, 0, 100, 0), stalled: 1e9 };
    let closest = Infinity;
    const [, follower] = run(graph, [leader, car(graph, 2, 0, 0, 13)], 40, input(), (cars) => {
      const [a, b] = cars;
      closest = Math.min(closest, (a?.s ?? 0) - (b?.s ?? 0) - 2 * half);
    });
    if (!follower) throw new Error("the follower left");
    const gap = 100 - follower.s - 2 * half;
    expect(follower.speed).toBeLessThan(0.05);
    expect(gap).toBeGreaterThan(IDM.minimumGap - 0.2);
    expect(gap).toBeLessThan(IDM.minimumGap + 1);
    expect(closest).toBeGreaterThan(IDM.minimumGap - 0.2);
  });

  it("carries on into the next lanes of its route", () => {
    const graph = junction();
    const lanes: number[] = [];
    run(graph, [car(graph, 1, 1, 80, 10)], 4, input(), (cars) => {
      const lane = cars[0]?.lane ?? -1;
      if (lanes.at(-1) !== lane) lanes.push(lane);
    });
    expect(lanes).toEqual([1, 3, 5]);
  });

  it("picks the next lane at a fork with the given choice", () => {
    const graph = graphOf([
      lane(
        [
          [0, 0],
          [0, -20],
        ],
        30,
        [1, 2],
        { to: 0 },
      ),
      lane(
        [
          [0, -20],
          [0, -40],
        ],
        30,
        [],
        { j: 0 },
      ),
      lane(
        [
          [0, -20],
          [5, -40],
        ],
        30,
        [],
        { j: 0 },
      ),
    ]);
    const first = createCar(
      graph,
      { id: 1, lane: 0, s: 0, speed: 0, variant: 0, paint: 0 },
      () => 0,
    );
    const second = createCar(
      graph,
      { id: 2, lane: 0, s: 0, speed: 0, variant: 0, paint: 0 },
      // A side street has two shares (A-340): 0 and 1 are the first lane, 2 and 3 the second.
      () => 2,
    );
    expect([first.route, second.route]).toEqual([[1], [2]]);
  });

  it("leaves at a dead end", () => {
    const graph = straight(50);
    expect(run(graph, [car(graph, 1, 0, 45, 10)], 2)).toEqual([]);
    // Also from a turn link with nothing after it.
    const cut = graphOf([
      lane(
        [
          [0, 0],
          [0, -20],
        ],
        30,
        [],
        { j: 0 },
      ),
    ]);
    expect(run(cut, [car(cut, 1, 0, 0, 10)], 3)).toEqual([]);
  });

  it.each([
    ["gives way to the road on its right", [1], true],
    ["goes first where it has the right of way", [], false],
  ])("%s", (_, yieldTo, waits) => {
    const graph = junction({ yieldTo });
    // The western car is 5 m nearer to the junction than the southern one.
    let westIn = Infinity;
    let southOut = Infinity;
    let slowest = Infinity;
    run(graph, [car(graph, 1, 0, 65, 12), car(graph, 2, 1, 60, 12)], 20, input(), (cars, time) => {
      const west = cars.find(({ id }) => id === 1);
      const south = cars.find(({ id }) => id === 2);
      if (west?.lane === 2) westIn = Math.min(westIn, time);
      if (south?.lane === 5) southOut = Math.min(southOut, time);
      if (west?.lane === 0) slowest = Math.min(slowest, west.speed);
    });
    expect(westIn < Infinity && southOut < Infinity).toBe(true);
    expect(westIn > southOut).toBe(waits);
    // The waiting car nearly stops; the other one keeps its pace.
    expect(slowest < 4).toBe(waits);
  });

  it("holds the stop line while a turn from another approach occupies the junction", () => {
    const graph = junction({ yieldTo: [] });
    const west = car(graph, 1, 0, 95 - half, 0);
    const inTurn = { ...car(graph, 2, 3, 5, 0), stalled: Infinity };
    run(graph, [west, inTurn], 1);
    expect([west.lane, west.s, west.speed, west.state]).toEqual([0, 95 - half, 0, "wait"]);
    run(graph, [west], DT);
    expect(west.state).toBe("drive");
  });

  it("waits for the claim of a crashed car until it runs out of patience", () => {
    const graph = junction({ yieldTo: [] });
    const west = car(graph, 1, 0, 95 - half, 0);
    const crashed = { ...car(graph, 2, 1, 60, 0), stalled: Infinity, reserved: 0 };
    run(graph, [west, crashed], 1);
    expect([west.s, west.speed, west.state]).toEqual([95 - half, 0, "wait"]);
    west.waited = 60;
    run(graph, [west, crashed], DT);
    expect(west.state).toBe("drive");
  });

  it.each([
    [60, 60],
    [60, 62],
    [58, 60],
  ])(
    "lets one car at a time into a junction without lights, first come first served (%i m, %i m)",
    (westS, southS) => {
      // REQ-026 (5), (6): no right of way between the two roads, so only the reservation
      // keeps two cars that arrive together from sharing the junction box.
      const graph = junction({ yieldTo: [] });
      const width = 1.8;
      let closest = Infinity;
      const left = run(
        graph,
        [car(graph, 1, 0, westS, 12), car(graph, 2, 1, southS, 12)],
        30,
        input(),
        (cars) => {
          const [a, b] = cars.map((one) => carPose(graph, one));
          if (!a || !b) return;
          // The cars cross at right angles: they touch when both lie within the other's box.
          const apart = Math.max(
            Math.abs(a.x - b.x) - half - width / 2,
            Math.abs(a.z - b.z) - half - width / 2,
          );
          closest = Math.min(closest, apart);
        },
      );
      expect(closest).toBeGreaterThan(0);
      expect(left).toEqual([]);
    },
  );

  it("keeps crossing cars apart in dense seeded traffic at a junction without rules", () => {
    // REQ-026 (5), (6): a new car every 2 s per approach with 80 % chance, 8 to 14 m/s.
    const graph = junction({ yieldTo: [] });
    const width = 1.8;
    // Axis-aligned half sizes: lanes 0, 2, 4 run along x, lanes 1, 3, 5 along z.
    const extent = (laneIndex: number) =>
      laneIndex % 2 === 0 ? { x: half, z: width / 2 } : { x: width / 2, z: half };
    let worst = Infinity;
    for (let seed = 1; seed <= 20; seed++) {
      let state = seed;
      const random = () => {
        state = (state * 1103515245 + 12345) % 2147483648;
        return state / 2147483648;
      };
      let cars: TrafficCar[] = [];
      let id = 0;
      for (let step = 1; step <= Math.round(120 / DT); step++) {
        if (step % Math.round(2 / DT) === 0) {
          for (const approach of [0, 1]) {
            const busy = cars.some((one) => one.lane === approach && one.s < 12);
            if (!busy && random() < 0.8) {
              cars.push(car(graph, ++id, approach, 0, 8 + 6 * random()));
            }
          }
        }
        cars = stepTraffic(graph, cars, DT, input());
        for (const [i, a] of cars.entries()) {
          for (const b of cars.slice(i + 1)) {
            if (a.lane % 2 === b.lane % 2) continue;
            const pa = carPose(graph, a);
            const pb = carPose(graph, b);
            const ea = extent(a.lane);
            const eb = extent(b.lane);
            const apart = Math.max(
              Math.abs(pa.x - pb.x) - ea.x - eb.x,
              Math.abs(pa.z - pb.z) - ea.z - eb.z,
            );
            worst = Math.min(worst, apart);
          }
        }
      }
    }
    expect(worst).toBeGreaterThan(0);
  }, 90_000);

  it("breaks a give-way deadlock after waiting", () => {
    const graph = graphOf([
      lane(
        [
          [-100, 0],
          [-5, 0],
        ],
        50,
        [2],
        { to: 0 },
        [1],
      ),
      lane(
        [
          [0, 100],
          [0, 5],
        ],
        50,
        [3],
        { to: 0 },
        [0],
      ),
      lane(
        [
          [-5, 0],
          [5, 0],
        ],
        50,
        [4],
        { j: 0 },
      ),
      lane(
        [
          [0, 5],
          [0, -5],
        ],
        50,
        [5],
        { j: 0 },
      ),
      lane(
        [
          [5, 0],
          [100, 0],
        ],
        50,
        [],
        { to: 1 },
      ),
      lane(
        [
          [0, -5],
          [0, -100],
        ],
        50,
        [],
        { to: 2 },
      ),
    ]);
    const left = run(graph, [car(graph, 1, 0, 70, 0), car(graph, 2, 1, 70, 0)], 40);
    expect(left).toEqual([]);
  });

  /**
   * Junction 0 around x = 0 and junction 1 around x = 12 with 2 m of road between them: a car
   * that waits for the next junction still stands in the last one and keeps it claimed. The
   * lanes 0 to 3 lead east, the lanes 4 to 7 west; `west` is the node that lane 5 leads to.
   */
  function neighbours(west: number) {
    const road = (from: number, to: number, z: number, next: number[], end: LaneEnd) =>
      lane(
        [
          [from, z],
          [to, z],
        ],
        30,
        next,
        end,
      );
    return graphOf([
      road(-5, 5, 0, [1], { j: 0 }),
      road(5, 7, 0, [2], { to: 1 }),
      road(7, 17, 0, [3], { j: 1 }),
      road(17, 118, 0, [], { to: 2 }),
      road(17, 7, -3, [5], { j: 1 }),
      road(7, 5, -3, [6], { to: west }),
      road(5, -5, -3, [7], { j: west }),
      road(-5, -106, -3, [], { to: 2 }),
    ]);
  }

  it.each([
    [0, 0],
    [0, 5],
    [5, 0],
  ])(
    "two cars that wait for each other in neighbouring junctions both get out (waited %i s and %i s)",
    (waited, other) => {
      const graph = neighbours(0);
      const east = { ...car(graph, 1, 0, 7, 0), reserved: 0, waited };
      const west = { ...car(graph, 2, 4, 7, 0), reserved: 1, waited: other };
      const order: number[] = [];
      let first: { time: number; other: number | undefined } | undefined;
      run(graph, [east, west], 30, input(), (cars, time) => {
        const lanes = new Map(cars.map(({ id, lane: at }) => [id, at]));
        for (const [id, at] of lanes) {
          if ((at === 3 || at === 7) && !order.includes(id)) order.push(id);
        }
        if (lanes.get(1) === 2) first ??= { time, other: lanes.get(2) };
      });
      // Both first run out of patience (4 s); then the lower number goes, and the other one
      // waits in its junction until its way is free.
      expect(order).toEqual([1, 2]);
      expect(first?.other).toBe(4);
      expect(first?.time).toBeGreaterThan(4);
      expect(first?.time).toBeLessThan(10);
    },
  );

  it("a claim of the car behind never holds the first car of the queue", () => {
    // Junction 0, then an approach of 9 m to junction 1. The car behind still stands in
    // junction 0 and has already claimed junction 1.
    const row = (from: number, to: number, next: number[], end: LaneEnd) =>
      lane(
        [
          [from, 0],
          [to, 0],
        ],
        30,
        next,
        end,
      );
    const queue = graphOf([
      row(-10, 0, [1], { j: 0 }),
      row(0, 9, [2], { to: 1 }),
      row(9, 19, [3], { j: 1 }),
      row(19, 119, [], { to: 2 }),
    ]);
    const front = car(queue, 1, 1, 4.5, 0);
    const behind = { ...car(queue, 2, 0, 9, 0), reserved: 1 };
    let first: number | undefined;
    run(queue, [front, behind], 20, input(), (cars, time) => {
      if (cars.some(({ id, lane: at }) => id === 1 && at === 3)) first ??= time;
    });
    expect(first).toBeLessThan(10);
  });

  it.each([
    ["ahead", 60, 75, false],
    ["behind", 75, 60, true],
  ])(
    "a claim of the car %s decides alone when both stand side by side on the approach",
    (_, own, claimer, goes) => {
      // The other car passes on the opposite lane, 3 m to the left, so it is nobody's leader. It
      // stands there with its claim; only the order of the two on the approach differs.
      const graph = junction({ yieldTo: [] });
      const other = { ...car(graph, 1, 0, claimer, 0), reserved: 0, shift: 3, stalled: 60 };
      const [, asks] = run(graph, [other, car(graph, 2, 0, own, 0)], 3.5, input());
      const limit = asks?.speed ?? 0;
      const [, free] = run(
        graph,
        [{ ...other, reserved: undefined }, car(graph, 2, 0, own, 0)],
        3.5,
      );
      expect(limit === free?.speed).toBe(goes);
      expect(asks?.waitsFor).toBeUndefined();
    },
  );

  it("sees an obstacle at the very edge of its way, also while it passes and across a lane", () => {
    // A car that stands 3 m left of its lane: somebody 0.25 m beyond its half width of 1.3 m.
    const graph = straight(400, 50);
    const speedWith = (obstacle: Obstacle, shift: number) => {
      const passing = { ...car(graph, 1, 0, 20, 5), shift, pass: { width: shift, until: 300 } };
      return run(graph, [passing], DT, input({ obstacles: [obstacle] }))[0]?.speed ?? 0;
    };
    // The lane leads north, so its left is west.
    const person = (x: number): Obstacle => ({ x, z: -26, radius: 0.3 });
    expect(speedWith(person(-3 - 1.3 - 0.25), 3)).toBeLessThan(5);
    expect(speedWith(person(-3 - 1.3 - 0.35), 3)).toBeGreaterThan(5);
    // A box reaches as far as its diagonal (4.123 m) when a corner points at the lane.
    const box = { heading: Math.atan2(4, 1), halfLength: 4, halfWidth: 1 };
    const across = (x: number): Obstacle => ({ x, z: -30, radius: 4, box });
    expect(speedWith(across(1.3 + 4.1), 0)).toBeLessThan(5);
    expect(speedWith(across(1.3 + 4.15), 0)).toBeGreaterThan(5);
  });

  it("keeps waiting for a car in the next junction that waits for somebody, not for it", () => {
    const graph = neighbours(2);
    const east = { ...car(graph, 1, 0, 7, 0), reserved: 0 };
    const west = { ...car(graph, 2, 4, 7, 0), reserved: 1 };
    // Somebody stands before the western car.
    const obstacles = [{ x: 7, z: -3, radius: 0.3 }];
    const cars = run(graph, [east, west], 30, input({ obstacles }));
    expect(cars.map(({ lane: at }) => at)).toEqual([0, 4]);
  });

  it("stops at a red light and drives on at green", () => {
    const graph = junction({ yieldTo: [] });
    let state: LightState = "red";
    const asked: [number, number][] = [];
    const lights = input({
      trafficLightState: (node, heading) => {
        asked.push([node, heading]);
        return state;
      },
    });
    const [waiting] = run(graph, [car(graph, 1, 0, 0, 13)], 20, lights);
    expect(waiting?.lane).toBe(0);
    expect(waiting?.speed).toBeLessThan(0.05);
    expect((waiting?.s ?? 0) + half).toBeLessThan(95);
    expect(asked[0]).toEqual([100, Math.PI / 2]);
    state = "green";
    const [gone] = run(graph, waiting ? [waiting] : [], 8, lights);
    expect(gone?.lane).toBe(4);
  });

  /** A road from west to east with a street to the north; lane 0 comes from the west, lane 1 from the east. */
  const crossroads = () =>
    graphOf([
      ...[
        lane(
          [
            [-100, 1.5],
            [-8, 1.5],
          ],
          50,
          [2, 3],
          { to: 0 },
        ),
        lane(
          [
            [100, -1.5],
            [8, -1.5],
          ],
          50,
          [4],
          { to: 0 },
        ),
        lane(
          [
            [-8, 1.5],
            [8, 1.5],
          ],
          50,
          [5],
          { j: 0 },
        ),
        lane(
          [
            [-8, 1.5],
            [0, 0],
            [1.5, -8],
          ],
          30,
          [6],
          { j: 0 },
        ),
        lane(
          [
            [8, -1.5],
            [-8, -1.5],
          ],
          50,
          [7],
          { j: 0 },
        ),
        lane(
          [
            [8, 1.5],
            [100, 1.5],
          ],
          50,
          [],
          { to: 1 },
        ),
        lane(
          [
            [1.5, -8],
            [1.5, -100],
          ],
          50,
          [],
          { to: 2 },
        ),
        lane(
          [
            [-8, -1.5],
            [-100, -1.5],
          ],
          50,
          [],
          { to: 1 },
        ),
      ],
    ]);
  /** The lanes of a car from each side, at each step; the one from the west goes `turn`. */
  function meet(turn: 0 | 1, state: LightState, behind = 0) {
    const graph = crossroads();
    // The last of the ways, or the first: each has its share of the count.
    const pick = (count: number) => turn * (count - 1);
    const start = (id: number, at: number, s: number) =>
      createCar(graph, { id, lane: at, s, speed: 0, variant: 0, paint: 0 }, pick);
    const seen: (number | undefined)[][] = [];
    let live = [start(1, 0, 88), start(2, 1, 88 - behind)];
    for (let i = 0; i < 15 * 30; i++) {
      live = stepTraffic(graph, live, DT, input({ pick, trafficLightState: () => state }));
      seen.push([1, 2].map((id) => live.find((one) => one.id === id)?.lane));
    }
    return seen;
  }

  it("REQ-026 at green both sides of a road drive at the same time; without a light one waits", () => {
    const together = (state: LightState) =>
      meet(0, state).some(([west, east]) => west === 2 && east === 4);
    expect([together("green"), together("off")]).toEqual([true, false]);
  });

  it("REQ-026 a left turn at green lets the cars that come towards it pass, then it goes", () => {
    for (const behind of [0, 15]) {
      const seen = meet(1, "green", behind);
      const turns = seen.findIndex(([west]) => west === 3);
      const passed = seen.findIndex(([, east]) => east === 7);
      expect(passed).toBeGreaterThan(0);
      expect(turns).toBeGreaterThanOrEqual(passed);
      expect(seen.at(-1)?.[0]).toBe(6);
    }
  });

  it("REQ-026 a left turn goes next after 45 s when the cars that come towards it never end", () => {
    const graph = crossroads();
    const pick = (count: number) => count - 1;
    const start = (id: number, at: number, s: number, way = pick) =>
      createCar(graph, { id, lane: at, s, speed: 0, variant: 0, paint: 0 }, way);
    const straightOn = () => 0;
    let live = [start(1, 0, 88), start(2, 1, 88, straightOn)];
    let turned = Infinity;
    for (let i = 0, id = 3; i < 70 * 30 && turned === Infinity; i++) {
      const row = live.filter(({ lane }) => lane === 1);
      if (row.every(({ s }) => s > 70)) live.push(start(id++, 1, 60, straightOn));
      live = stepTraffic(graph, live, DT, input({ trafficLightState: () => "green" }));
      if (live.some(({ id, lane }) => id === 1 && lane === 3)) turned = i * DT;
    }
    expect([turned > 45, turned < 55]).toEqual([true, true]);
  });

  it.each([60, 200])(
    "REQ-026 a left turn at green does not mind the next junction, %i m farther on",
    (length) => {
      // From the west to the north; there a street from the east crosses at a second junction.
      const graph = graphOf([
        lane(
          [
            [-100, 1.5],
            [-8, 1.5],
          ],
          50,
          [1],
          { to: 0 },
        ),
        lane(
          [
            [-8, 1.5],
            [0, 0],
            [1.5, -8],
          ],
          30,
          [2],
          { j: 0 },
        ),
        lane(
          [
            [1.5, -8],
            [1.5, -length],
          ],
          50,
          [3],
          { to: 2 },
        ),
        lane(
          [
            [1.5, -length],
            [1.5, -length - 16],
          ],
          50,
          [4],
          { j: 2 },
        ),
        lane(
          [
            [1.5, -length - 16],
            [1.5, -length - 200],
          ],
          50,
          [],
          { to: 1 },
        ),
        lane(
          [
            [100, -length - 8],
            [9, -length - 8],
          ],
          50,
          [6],
          { to: 2 },
        ),
        lane(
          [
            [9, -length - 8],
            [-9, -length - 8],
          ],
          50,
          [7],
          { j: 2 },
        ),
        lane(
          [
            [-9, -length - 8],
            [-200, -length - 8],
          ],
          50,
          [],
          { to: 1 },
        ),
      ]);
      let turned = Infinity;
      let crossed = Infinity;
      const cars = [car(graph, 1, 0, 88, 0), car(graph, 2, 5, 70, 0)];
      run(graph, cars, 20, input({ trafficLightState: () => "green" }), (live, time) => {
        const on = (id: number) => live.find((one) => one.id === id)?.lane;
        if (on(1) === 1) turned = Math.min(turned, time);
        if (on(2) === 6) crossed = Math.min(crossed, time);
      });
      // It turns at once, and does not wait until the other one is over its own junction.
      expect(turned).toBeLessThan(2.5);
      expect(crossed).toBeGreaterThan(turned);
    },
  );

  it("REQ-026 waits for a car on the junction at the short end of its street", () => {
    // Lane 2 is 3 m long and leads nowhere, so the car has no way over node 2, where another one drives.
    const graph = graphOf([
      lane(
        [
          [-100, 0],
          [-5, 0],
        ],
        50,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [-5, 0],
          [5, 0],
        ],
        50,
        [2],
        { j: 0 },
      ),
      lane(
        [
          [5, 0],
          [8, 0],
        ],
        50,
        [],
        { to: 2 },
      ),
      lane(
        [
          [12, 40],
          [12, 5],
        ],
        50,
        [4],
        { to: 2 },
      ),
      lane(
        [
          [12, 5],
          [12, -5],
        ],
        50,
        [5],
        { j: 2 },
      ),
      lane(
        [
          [12, -5],
          [12, -60],
        ],
        50,
        [],
        { to: 1 },
      ),
    ]);
    const crossing = { ...car(graph, 2, 4, 2, 0), stalled: 3 };
    const seen: (number | undefined)[] = [];
    const green = input({ trafficLightState: () => "green" });
    run(graph, [car(graph, 1, 0, 90, 0), crossing], 15, green, (live) => {
      seen.push(live.find(({ id }) => id === 1)?.lane);
    });
    // While the other one stands there it stays before the junction, then it drives out of the map.
    expect(seen[Math.round(2.5 / DT)]).toBe(0);
    expect(seen.at(-1)).toBeUndefined();
  });

  it("drives on at red when it is too close to stop", () => {
    const graph = junction({ yieldTo: [] });
    const red = input({ trafficLightState: () => "red" });
    const green = input({ trafficLightState: () => "green" });
    const [passed] = run(graph, [car(graph, 1, 0, 90, 13)], 1, red);
    const [unrestricted] = run(graph, [car(graph, 1, 0, 90, 13)], 1, green);
    expect(passed?.lane).toBe(2);
    expect(passed).toEqual(unrestricted);
  });

  it("drives through amber when it is too close to stop", () => {
    const graph = junction({ yieldTo: [] });
    const amber = input({ trafficLightState: () => "amber" });
    expect(run(graph, [car(graph, 1, 0, 90, 13)], 1, amber)[0]?.lane).toBe(2);
  });

  it("brakes for a pedestrian on its lane but not for one beside it", () => {
    const graph = straight(400, 50);
    const onLane: Obstacle = { x: 0.5, z: -60, radius: 0.4 };
    const [stopped] = run(graph, [car(graph, 1, 0, 0, 13)], 15, input({ obstacles: [onLane] }));
    expect(stopped?.speed).toBeLessThan(0.05);
    expect((stopped?.s ?? 0) + half + 0.4).toBeLessThan(60);
    const beside: Obstacle = { x: 4, z: -60, radius: 0.4 };
    const [passed] = run(graph, [car(graph, 1, 0, 0, 13)], 15, input({ obstacles: [beside] }));
    expect(passed?.s).toBeGreaterThan(100);
  });

  it("ignores a person who stands beyond the end of a lane that the car turns off", () => {
    // A T-junction: the car comes from the west and turns north. The person stands on the far
    // sidewalk, 12 m past the end of the western lane and exactly in line with it.
    const turn = graphOf([
      lane(
        [
          [-100, 0],
          [-5, 0],
        ],
        30,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [-5, 0],
          [0, -5],
        ],
        30,
        [2],
        { j: 0 },
      ),
      lane(
        [
          [0, -5],
          [0, -200],
        ],
        30,
        [],
        { to: 1 },
      ),
    ]);
    const across: Obstacle = { x: 7, z: 0, radius: 0.3 };
    const [passed] = run(turn, [car(turn, 1, 0, 40, 8)], 15, input({ obstacles: [across] }));
    expect(passed?.lane).toBe(2);
    // On the lane itself, just before its end, the person still stops the car.
    const onLane: Obstacle = { x: -6, z: 0, radius: 0.3 };
    const [stopped] = run(turn, [car(turn, 1, 0, 40, 8)], 15, input({ obstacles: [onLane] }));
    expect([stopped?.lane, (stopped?.speed ?? 1) < 0.05]).toEqual([0, true]);
  });

  it("ignores obstacles behind it and far away", () => {
    const graph = straight(400, 50);
    const behind: Obstacle = { x: 0, z: -10, radius: 0.4 };
    const far: Obstacle = { x: 0, z: -390, radius: 0.4 };
    const [moving] = run(graph, [car(graph, 1, 0, 20, 13)], 1, input({ obstacles: [behind, far] }));
    expect(moving?.speed).toBeGreaterThan(13);
  });

  it("slows down before a slow turn", () => {
    const graph = graphOf([
      lane(
        [
          [0, 0],
          [0, -100],
        ],
        50,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [0, -100],
          [5, -105],
        ],
        10,
        [2],
        { j: 0 },
      ),
      lane(
        [
          [5, -105],
          [100, -105],
        ],
        50,
        [],
        { to: 1 },
      ),
    ]);
    let entry = Infinity;
    run(graph, [car(graph, 1, 0, 0, 13.9)], 15, input(), (cars) => {
      if (cars[0]?.lane === 1) entry = Math.min(entry, cars[0].speed);
    });
    expect(entry).toBeLessThan(10 / 3.6 + 0.5);
  });

  it("stands still while stalled after a crash", () => {
    const graph = straight(400, 50);
    const [crashed] = run(graph, [{ ...car(graph, 1, 0, 10, 10), stalled: 1 }], 0.5);
    expect([crashed?.s, crashed?.speed]).toEqual([10, 0]);
    const [again] = run(graph, crashed ? [crashed] : [], 1);
    expect(again?.s).toBeGreaterThan(10);
  });
});

it("passes the unknown node sentinel to the light lookup if the OSM ID is absent", () => {
  const graph = { ...junction(), nodeIds: [] };
  const approaching = car(graph, 1, 0, 90, 0);
  const nodes: { id: number; heading: number }[] = [];
  run(
    graph,
    [approaching],
    DT,
    input({
      trafficLightState: (id, heading) => {
        nodes.push({ id, heading });
        return "red";
      },
    }),
  );
  expect(nodes).toEqual([{ id: -1, heading: Math.PI / 2 }]);
});

it("uses zero speed for a wreck obstacle without a velocity reading", () => {
  const graph = straight();
  const stopped = car(graph, 1, 0, 10, 0);
  run(
    graph,
    [stopped],
    DT,
    input({
      obstacles: [{ x: 0, z: -13.1, radius: 2, wreck: true }],
    }),
  );
  expect(stopped.state).toBe("wait");
  expect(stopped.speed).toBe(0);
  expect(stopped.blocked).toBe(DT);
});

it("keeps a following lane clear when an adjacent car has no known width", () => {
  const graph = straight();
  const followingSpeed = (variant: number) => {
    const passing = { ...car(graph, 1, 0, 20, 0), variant, shift: 2, stalled: 1 };
    const follower = car(graph, 2, 0, 17, 0);
    stepTraffic(graph, [passing, follower], DT, input());
    return follower.speed;
  };
  // At this offset the hatchback reaches into the lane but a zero-width car does not.
  expect(followingSpeed(0)).toBe(0);
  expect(followingSpeed(-1)).toBe(IDM.maxAcceleration * DT);
});

it("falls back to lane zero when the route picker cannot select a continuation", () => {
  const graph = junction();
  // More than all shares together.
  const next = createCar(graph, { ...car(graph, 1, 0, 90, 0) }, () => 1000);
  expect(next.route).toEqual([0]);
  expect(carPose(graph, next)).toEqual({ x: -10, z: 0, heading: Math.PI / 2 });
});
