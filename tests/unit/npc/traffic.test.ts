// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { CAR_SHAPES } from "../../../src/npc/carShapes";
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
      () => 1,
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
  const next = createCar(graph, { ...car(graph, 1, 0, 90, 0) }, () => -1);
  expect(next.route).toEqual([0]);
  expect(carPose(graph, next)).toEqual({ x: -10, z: 0, heading: Math.PI / 2 });
});
