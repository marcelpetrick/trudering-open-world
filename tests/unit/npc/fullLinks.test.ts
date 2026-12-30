// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026: traffic never locks up for good. A car drives into a junction only when the link
// behind it has room for it, on a drawn junction pair and on the shipped map.
import { describe, expect, it } from "vitest";
import { boxGap, type Box } from "../../../src/cars/collision";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { lanePose, type Lane, type RoadGraph } from "../../../src/npc/graph";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { CAR_RING, PEDESTRIAN_RING } from "../../../src/npc/spawn";
import {
  carPose,
  createCar,
  lightsOff,
  stepTraffic,
  type TrafficCar,
  type TrafficLightState,
} from "../../../src/npc/traffic";
import { signalGroups } from "../../../src/street/approaches";
import { carAspect } from "../../../src/street/signals";
import { loadRealWorld } from "../police/realWorld";
import { alone } from "./alone";
import { graphOf, lane } from "./fixtures";

const DT = 1 / 30;
const [{ length: LENGTH, width: WIDTH }] = CAR_SHAPES;
const half = LENGTH / 2;

function car(graph: RoadGraph, id: number, at: number, s: number, speed = 0) {
  return createCar(graph, { id, lane: at, s, speed, variant: 0, paint: 0 }, () => 0);
}

function run(
  graph: RoadGraph,
  cars: TrafficCar[],
  seconds: number,
  watch?: () => void,
  trafficLightState: TrafficLightState = lightsOff,
) {
  let live = cars;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    live = stepTraffic(graph, live, DT, {
      obstacles: [],
      trafficLightState,
      pick: () => 0,
    });
    watch?.();
  }
  return live;
}

const boxOf = (graph: RoadGraph, one: TrafficCar): Box => ({
  ...carPose(graph, one),
  halfLength: half,
  halfWidth: WIDTH / 2,
});

/**
 * One road east through the junctions 0 and 1 with a link of `link` m between them, and a road
 * from the south into each. Lanes: 0 approach, 1 across junction 0, 2 link, 3 across junction 1,
 * 4 exit, 5 approach from the south to junction 1, 6 across it to the north, 7 its exit.
 */
function pair(link: number, limit = 30) {
  const end = 10 + link;
  const row = (from: number, to: number, next: number[], at: { to: number } | { j: number }) =>
    lane(
      [
        [from, 0],
        [to, 0],
      ],
      limit,
      next,
      at,
    );
  const column = (from: number, to: number, next: number[], at: { to: number } | { j: number }) =>
    lane(
      [
        [end + 5, from],
        [end + 5, to],
      ],
      30,
      next,
      at,
    );
  return graphOf([
    row(-100, 0, [1], { to: 0 }),
    row(0, 10, [2], { j: 0 }),
    row(10, end, [3], { to: 1 }),
    row(end, end + 10, [4], { j: 1 }),
    row(end + 10, end + 200, [], { to: 2 }),
    column(100, 5, [6], { to: 1 }),
    column(5, -5, [7], { j: 1 }),
    column(-5, -200, [], { to: 2 }),
  ]);
}

describe("a car waits before a junction until the link behind it has room (REQ-026)", () => {
  /** Where a car ends up that comes to junction 0 while another one stands on the link. */
  function comes(link: number, standsAt: number) {
    const graph = pair(link);
    const stands = { ...car(graph, 1, 2, standsAt), stalled: Infinity };
    const [, comer] = run(graph, [stands, car(graph, 2, 0, 60, 8)], 30);
    if (!comer) throw new Error("the car left");
    return comer;
  }

  it("holds the car at the stop line of a full link of 9 m, past the time of its patience", () => {
    const waits = comes(9, 9 - half - 2);
    expect([waits.lane, waits.speed < 0.05]).toEqual([0, true]);
    expect(waits.waited).toBeGreaterThan(10);
    expect(waits.reserved).toBeUndefined();
  });

  it("needs the length of the car and a gap of 2.5 m behind the last car", () => {
    // The rear of the last car stands 6.5 m and 6.3 m behind the start of the link.
    expect(comes(30, LENGTH + 2.6 + half).lane).toBe(2);
    expect(comes(30, LENGTH + 2.4 + half).lane).toBe(0);
  });

  it("counts cars that still roll up to the ones ahead as if they stood there", () => {
    const graph = pair(12);
    // The first one waits at the end of the link; the second still rolls behind it.
    const first = { ...car(graph, 1, 2, 9), stalled: Infinity };
    const second = car(graph, 2, 2, 2, 1);
    const [, , third] = run(graph, [first, second, car(graph, 3, 0, 80, 8)], 20);
    expect([third?.lane, (third?.speed ?? 1) < 0.05]).toEqual([0, true]);
  });

  it("counts a car that still crosses the junction on its way to the link", () => {
    const graph = pair(12);
    const first = { ...car(graph, 1, 2, 9), stalled: Infinity };
    const cars = [first, car(graph, 2, 1, 1, 8), car(graph, 3, 0, 84, 8)];
    const [, , third] = run(graph, cars, 20);
    expect([third?.lane, (third?.speed ?? 1) < 0.05]).toEqual([0, true]);
  });

  it("goes on as soon as there is room", () => {
    const graph = pair(9);
    const stands = { ...car(graph, 1, 2, 5), stalled: 20 };
    let entered = Infinity;
    const comer = car(graph, 2, 0, 60, 8);
    let time = 0;
    run(graph, [stands, comer], 40, () => {
      time += DT;
      if (comer.lane === 1) entered = Math.min(entered, time);
    });
    expect(entered).toBeGreaterThan(20);
    expect(entered).toBeLessThan(28);
  });

  it("takes two junctions at once where the link between them is too short to stand on", () => {
    const graph = pair(3);
    const blocks = { ...car(graph, 1, 6, 5), stalled: 10 };
    const comer = car(graph, 2, 0, 60, 8);
    const south = car(graph, 3, 5, 0, 8);
    let stoodBetween = false;
    let apart = Infinity;
    let live = [blocks, comer, south];
    live = run(graph, live, 60, () => {
      if (comer.lane > 0 && comer.lane < 4 && comer.speed < 0.05) stoodBetween = true;
      const gap = boxGap(boxOf(graph, comer), boxOf(graph, south));
      if (comer.lane < 4 && south.lane < 7) apart = Math.min(apart, gap);
    });
    // Junction 1 is busy, so the car waits before junction 0; nobody else gets in between.
    expect(stoodBetween).toBe(false);
    expect(apart).toBeGreaterThan(0);
    expect(live).toEqual([]);
  });
});

describe("the next place on a full link goes to who has waited longer than 45 s (REQ-026)", () => {
  /**
   * A main street east through junction 0, and a side street from the south into the same link behind
   * it. Lanes: 0 main approach, 1 across, 2 link of 30 m, 3 side approach, 4 its turn into the link,
   * 5 the way of the side street straight on, 6 its exit.
   */
  const merge = () =>
    graphOf([
      lane(
        [
          [-100, 0],
          [0, 0],
        ],
        30,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [0, 0],
          [10, 0],
        ],
        30,
        [2],
        { j: 0 },
      ),
      lane(
        [
          [10, 0],
          [40, 0],
        ],
        30,
        [],
        { to: 1 },
      ),
      lane(
        [
          [5, 100],
          [5, 5],
        ],
        30,
        [4, 5],
        { to: 0 },
      ),
      lane(
        [
          [5, 5],
          [10, 0],
        ],
        30,
        [2],
        { j: 0 },
      ),
      lane(
        [
          [5, 5],
          [5, -5],
        ],
        30,
        [6],
        { j: 0 },
      ),
      lane(
        [
          [5, -5],
          [5, -200],
        ],
        30,
        [],
        { to: 2 },
      ),
    ]);
  /** Green for the main street until the lights change, then for the side street. */
  const eastGreen: TrafficLightState = (_, heading) => (Math.sin(heading) > 0.5 ? "green" : "red");
  const northGreen: TrafficLightState = (_, heading) => (Math.sin(heading) > 0.5 ? "red" : "green");

  /** One place is left on the link. A car of the main street and one of the side street want it. */
  function scene(change: { main?: Partial<TrafficCar>; side?: Partial<TrafficCar> } = {}) {
    const graph = merge();
    const stands = { ...car(graph, 1, 2, LENGTH + 2.6 + half), stalled: Infinity };
    const main = { ...car(graph, 2, 0, 100 - half - 2), ...change.main };
    const side = { ...car(graph, 3, 3, 95 - half - 2), route: [4, 2], ...change.side };
    return { graph, stands, main, side, cars: [stands, main, side] };
  }

  it("a car of the main street leaves it to them, and they take it at their next green", () => {
    const { graph, main, side, cars } = scene({ side: { waited: 46 } });
    run(graph, cars, 20, undefined, eastGreen);
    expect([main.lane, main.speed < 0.05, main.waitsFor]).toEqual([0, true, side.id]);
    expect(main.reserved).toBeUndefined();
    run(graph, cars, 10, undefined, northGreen);
    expect([main.lane, side.lane]).toEqual([0, 2]);
  });

  it("a car of the main street takes it while they have waited for a shorter time", () => {
    const { graph, main, side, cars } = scene({ side: { waited: 35 } });
    run(graph, cars, 8, undefined, eastGreen);
    expect([main.lane, side.lane]).toEqual([2, 3]);
  });

  it("who has waited as long themselves does not leave it to anybody", () => {
    const { graph, main, cars } = scene({ main: { waited: 46 }, side: { waited: 60 } });
    run(graph, cars, 8, undefined, eastGreen);
    expect(main.lane).toBe(2);
  });

  it("nobody leaves it to a car that goes another way", () => {
    const { graph, main, cars } = scene({ side: { waited: 46, route: [5, 6] } });
    run(graph, cars, 8, undefined, eastGreen);
    expect(main.lane).toBe(2);
  });

  it("the first car of a queue does not leave it to one behind it", () => {
    const { graph, stands, main } = scene();
    const behind = { ...car(graph, 4, 0, main.s - LENGTH - 2), waited: 46 };
    run(graph, [stands, main, behind], 8, undefined, eastGreen);
    expect(main.lane).toBe(2);
  });

  it("a car that is on the junction already does not stop there for them", () => {
    const row = (from: number, to: number, next: number[], end: { to: number } | { j: number }) =>
      lane(
        [
          [from, 0],
          [to, 0],
        ],
        30,
        next,
        end,
      );
    const column = (points: [number, number][], next: number[], end: object) =>
      lane(points, 30, next, end as { to: number } | { j: number });
    // Two junctions with a link of 3 m between them; the side street joins at the second one.
    const graph = graphOf([
      row(-100, 0, [1], { to: 0 }),
      row(0, 10, [2], { j: 0 }),
      row(10, 13, [3], { to: 1 }),
      row(13, 23, [4], { j: 1 }),
      row(23, 53, [], { to: 2 }),
      column(
        [
          [18, 100],
          [18, 5],
        ],
        [6],
        { to: 1 },
      ),
      column(
        [
          [18, 5],
          [23, 0],
        ],
        [4],
        { j: 1 },
      ),
    ]);
    const stands = { ...car(graph, 1, 4, LENGTH + 2.6 + half), stalled: Infinity };
    const side = { ...car(graph, 3, 5, 95 - half - 2), waited: 46 };
    const inside = { ...car(graph, 2, 1, 4), reserved: 0, byLight: true };
    run(graph, [stands, inside, side], 10, undefined, eastGreen);
    expect(inside.lane).toBe(4);
    // Before the first junction it leaves the place to them.
    const outside = car(graph, 2, 0, 100 - half - 2);
    run(graph, [stands, outside, side], 10, undefined, eastGreen);
    expect(outside.lane).toBe(0);
  });

  it("nobody leaves it to a car that cannot get past a thing in its way", () => {
    const { graph, main, side, cars } = scene({ side: { s: 60, waited: 46, blocked: 4 } });
    // Wider than the street, so that nobody goes round it.
    const box = { heading: 0, halfLength: 1, halfWidth: 4 };
    const parked = { x: 5, z: 40 - half - 3, radius: 1, player: true, speed: 0, box };
    let live: readonly TrafficCar[] = cars;
    for (let i = 0; i < 8 / DT; i++)
      live = stepTraffic(graph, live, DT, {
        obstacles: [parked],
        trafficLightState: eastGreen,
        pick: () => 0,
      });
    expect([main.lane, side.lane, side.blocked > 4]).toEqual([2, 3, true]);
  });

  describe("while the player on foot is before a car", () => {
    /** Where the car of the main street is after 12 s; the player stands `ahead` m before the side car. */
    function comes(ahead: number, one: ReturnType<typeof scene>, seconds = 12) {
      const front = carPose(one.graph, one.side).z - half;
      const player = { x: 5, z: front - ahead, radius: 0.35, player: true, speed: 0 };
      let live: readonly TrafficCar[] = one.cars;
      for (let i = 0; i < seconds / DT; i++)
        live = stepTraffic(one.graph, live, DT, {
          obstacles: [player],
          trafficLightState: eastGreen,
          pick: () => 0,
        });
      return one.main.lane;
    }

    it.each([
      ["before the stop line", 1],
      ["on the junction behind it", 4],
    ])("nobody keeps the place for it: %s", (_, ahead) => {
      const one = scene({ side: { waited: 46 } });
      expect(comes(ahead, one)).toBe(2);
      expect([one.side.lane, one.side.waited > 45]).toEqual([3, true]);
    });

    it("it keeps its place for the first 3 s, and with the player farther away than 8 m", () => {
      expect(comes(1, scene({ side: { waited: 46 } }), 2.9)).toBe(0);
      expect(comes(8.5, scene({ side: { waited: 46 } }))).toBe(0);
    });

    it("nobody keeps it for those behind that car, but for those before the player", () => {
      const queue = (ahead: number) => {
        const one = scene({ side: { waited: 46 } });
        const behind = {
          ...car(one.graph, 4, 3, one.side.s - LENGTH - 6),
          route: [4, 2],
          waited: 46,
        };
        return { one: { ...one, cars: [...one.cars, behind] }, ahead };
      };
      const [both, second] = [queue(1), queue(-LENGTH - 2)];
      expect(comes(both.ahead, both.one)).toBe(2);
      expect(comes(second.ahead, second.one)).toBe(0);
    });
  });
});

describe("two junctions with a link between them that is too short to stand on (REQ-026)", () => {
  it("do not hold up a car behind one that drives ahead on the same way", () => {
    const graph = pair(3);
    const [ahead, follower] = [car(graph, 1, 0, 90, 8), car(graph, 2, 0, 70, 8)];
    let slowest = Infinity;
    run(graph, [ahead, follower], 12, () => (slowest = Math.min(slowest, follower.speed)));
    expect(follower.lane).toBe(4);
    // Were it to wait until the first one has left both junctions, it would slow down to 2.5 m/s.
    expect(slowest).toBeGreaterThan(4);
  });

  it("do not hold up the first car when the one behind it has claimed them", () => {
    const graph = pair(3);
    const first = car(graph, 1, 0, 96);
    const claims = { ...car(graph, 2, 0, 88), reserved: 0 };
    run(graph, [first, claims], 15);
    expect(first.lane).toBe(4);
  });

  it("do not hold a car whose way ends behind them, nor cars at other junctions", () => {
    const row = (x: number, z: number, long: number, next: number[], at: object) =>
      lane(
        [
          [x, z],
          [x + long, z],
        ],
        30,
        next,
        at as { to: number } | { j: number },
      );
    const graph = graphOf([
      row(-100, 0, 100, [1], { to: 0 }),
      row(0, 0, 10, [2], { j: 0 }),
      row(10, 0, 3, [], { to: 1 }),
      row(-100, 50, 100, [4], { to: 2 }),
      row(0, 50, 10, [5], { j: 2 }),
      row(10, 50, 100, [], { to: 1 }),
    ]);
    const cars = [car(graph, 1, 0, 80, 8), car(graph, 2, 3, 80, 8)];
    let slowest = Infinity;
    const left = run(graph, cars, 25, () => {
      slowest = Math.min(slowest, ...cars.map(({ speed }) => speed));
    });
    expect([left.length, slowest > 5]).toEqual([0, true]);
  });

  it("show their light before the first of them: red at the second one holds the car there", () => {
    const graph = pair(3);
    // The node with the OSM number 200 is junction 1.
    const [waits] = run(graph, [car(graph, 1, 0, 60, 8)], 20, undefined, (node) =>
      node === 200 ? "red" : "off",
    );
    expect([waits?.lane, (waits?.speed ?? 1) < 0.05]).toEqual([0, true]);
  });

  it("are crossed in one go at green, whatever the light between them shows", () => {
    const graph = pair(3);
    const crosses = car(graph, 1, 0, 60, 8);
    let slowest = Infinity;
    run(
      graph,
      [crosses],
      20,
      () => (slowest = Math.min(slowest, crosses.speed)),
      (node) => (node === 200 ? "red" : "green"),
    );
    expect(crosses.lane).toBe(4);
    expect(slowest).toBeGreaterThan(5);
  });

  it("are crossed in one go also by a car that still drives slowly between them", () => {
    const graph = pair(6);
    const slow = { ...car(graph, 1, 1, 5), reserved: 0 };
    run(graph, [slow], 20, undefined, (node) => (node === 200 ? "red" : "green"));
    expect(slow.lane).toBe(4);
  });

  it("brakes in time for a busy junction close behind the one that the car crosses", () => {
    // At 50 km/h it needs 24 m to stop, and the second stop line is 18 m behind the first.
    const graph = pair(8, 50);
    const blocks = { ...car(graph, 1, 6, 5), stalled: Infinity };
    const comer = car(graph, 2, 0, 40, 50 / 3.6);
    run(graph, [blocks, comer], 20);
    expect([comer.lane, comer.speed < 0.05]).toEqual([2, true]);
    expect(comer.s + half).toBeLessThan(8);
  });
});

describe("cars that wait for each other in a circle (REQ-026)", () => {
  /** Two links of 9 m between the junctions 0 and 1, `apart` m apart; every way leads round. */
  function ring(apart: number) {
    const points = (...xz: [number, number][]) => xz;
    return graphOf([
      lane(points([0, 0], [9, 0]), 30, [1], { to: 1 }),
      lane(points([9, 0], [14, 0], [14, -apart], [9, -apart]), 30, [2], { j: 1 }),
      lane(points([9, -apart], [0, -apart]), 30, [3], { to: 0 }),
      lane(points([0, -apart], [-5, -apart], [-5, 0], [0, 0]), 30, [0], { j: 0 }),
    ]);
  }

  it("both leave when each stands on the link that the other one needs", () => {
    const graph = ring(6);
    const cars = [car(graph, 1, 0, 9 - half - 2), car(graph, 2, 2, 9 - half - 2)] as const;
    const rounds = [0, 0];
    const last = [0, 2];
    let gap = Infinity;
    run(graph, [...cars], 120, () => {
      cars.forEach((one, i) => {
        if (one.lane !== last[i]) rounds[i] = (rounds[i] ?? 0) + 1;
        last[i] = one.lane;
      });
      gap = Math.min(gap, boxGap(boxOf(graph, cars[0]), boxOf(graph, cars[1])));
    });
    expect(Math.min(...rounds)).toBeGreaterThanOrEqual(8);
    expect(gap).toBeGreaterThan(0);
  });

  /** Two cars that stand in neighbouring junctions and wait for each other, `apart` m aside. */
  function face(apart: number) {
    const row = (from: number, to: number, z: number, next: number[], end: object) =>
      lane(
        [
          [from, z],
          [to, z],
        ],
        30,
        next,
        end as { to: number } | { j: number },
      );
    const graph = graphOf([
      row(-5, 5, 0, [1], { j: 0 }),
      row(5, 7, 0, [2], { to: 1 }),
      row(7, 17, 0, [3], { j: 1 }),
      row(17, 118, 0, [], { to: 2 }),
      row(17, 7, -apart, [5], { j: 1 }),
      row(7, 5, -apart, [6], { to: 0 }),
      row(5, -5, -apart, [7], { j: 0 }),
      row(-5, -106, -apart, [], { to: 2 }),
    ]);
    const east = { ...car(graph, 1, 0, 6), reserved: 0 };
    const west = { ...car(graph, 2, 4, 6), reserved: 1 };
    let gap = Infinity;
    const left = run(graph, [east, west], 40, () => {
      gap = Math.min(gap, boxGap(boxOf(graph, east), boxOf(graph, west)));
    });
    return { left: left.length, gap };
  }

  it("the first one goes only when its way is clear of the other one's body", () => {
    // Side by side with 0.28 m between the bodies: both get out.
    const free = face(WIDTH + 0.28);
    expect([free.left, free.gap > 0]).toEqual([0, true]);
    // With 0.12 m nobody squeezes through.
    const tight = face(WIDTH + 0.12);
    expect([tight.left, tight.gap > 0]).toEqual([2, true]);
    const blocked = face(1);
    expect([blocked.left, blocked.gap > 0]).toEqual([2, true]);
  });
});

describe("short dead ends (REQ-026)", () => {
  /** An approach with a way straight on and a dead end of `length` m to the right. */
  function fork(length: number, onlyWay = false) {
    const points = (...xz: [number, number][]) => xz;
    return graphOf([
      lane(points([0, 100], [0, 5]), 30, onlyWay ? [2] : [1, 2], { to: 0 }),
      lane(points([0, 5], [0, -5]), 30, [3], { j: 0 }),
      lane(points([0, 5], [5, 0]), 30, [4], { j: 0 }),
      lane(points([0, -5], [0, -300]), 30, [], { to: 1 }),
      lane(points([5, 0], [5 + length, 0]), 30, [5], { to: 2 }),
      lane(points([5 + length, 0], [5 + length, -3]), 30, [6], { j: 2 }),
      lane(points([5 + length, -3], [5, -3]), 30, [7], { to: 0 }),
      lane(points([5, -3], [0, -5]), 30, [3], { j: 0 }),
    ]);
  }
  const firstTurn = (graph: RoadGraph) =>
    createCar(
      graph,
      { id: 1, lane: 0, s: 50, speed: 0, variant: 0, paint: 0 },
      (count) => count - 1,
    ).route[0];

  it("are left out when there is another way", () => {
    expect([firstTurn(fork(14.9)), firstTurn(fork(15.1))]).toEqual([1, 2]);
    expect(firstTurn(fork(10, true))).toBe(2);
  });

  /** The same dead end, but a node cuts it in two: `first` m before it and `second` m behind it. */
  function cut(first: number, second: number) {
    const points = (...xz: [number, number][]) => xz;
    const middle = 5 + first;
    const end = Math.round((middle + 1 + second) * 10) / 10;
    const lanes = [
      lane(points([0, 100], [0, 5]), 30, [1, 2], { to: 0 }),
      lane(points([0, 5], [0, -5]), 30, [3], { j: 0 }),
      lane(points([0, 5], [5, 0]), 30, [4], { j: 0 }),
      lane(points([0, -5], [0, -300]), 30, [], { to: 1 }),
      lane(points([5, 0], [middle, 0]), 30, [5], { to: 2 }),
      lane(points([middle, 0], [middle + 1, 0]), 30, [6], { j: 2 }),
      lane(points([middle + 1, 0], [end, 0]), 30, [7], { to: 3 }),
      lane(points([end, 0], [end, -3]), 30, [8], { j: 3 }),
      lane(points([end, -3], [middle + 1, -3]), 30, [9], { to: 2 }),
      lane(points([middle + 1, -3], [middle, -3]), 30, [10], { j: 2 }),
      lane(points([middle, -3], [5, -3]), 30, [11], { to: 0 }),
      lane(points([5, -3], [0, -5]), 30, [3], { j: 0 }),
    ];
    const nodes = { id: [100, 200, 300, 400], xz: [0, 0, 0, -3000, 50, 0, 200, 0] };
    return graphOf(lanes, undefined, nodes);
  }

  it("count as one dead end when a node cuts them in two", () => {
    expect([firstTurn(cut(3, 11.9)), firstTurn(cut(3, 12.1))]).toEqual([1, 2]);
  });

  it("hold the next car back until the first one has turned round and is out again", () => {
    // The end of the street at (-2825, -1179) on the shipped map: a node 1 m before its end.
    const points = (...xz: [number, number][]) => xz;
    const graph = graphOf([
      lane(points([0, 70], [0, 4]), 30, [1], { to: 0 }),
      lane(points([0, 4], [0, 0]), 30, [2], { j: 0 }),
      lane(points([0, 0], [0, -1]), 30, [3], { to: 1 }),
      lane(points([0, -1], [0, -2], [-2, -1]), 5, [4], { j: 1 }),
      lane(points([-2, -1], [-2, 0]), 30, [5], { to: 0 }),
      lane(points([-2, 0], [-2, 4]), 30, [6], { j: 0 }),
      lane(points([-2, 4], [-2, 70]), 30, [], { to: 2 }),
    ]);
    const cars = [58, 51, 44].map((s, id) =>
      createCar(graph, { id, lane: 0, s, speed: 8, variant: 2, paint: 0 }, () => 0),
    );
    expect(run(graph, cars, 90)).toEqual([]);
  });
});

describe("a new car (REQ-026)", () => {
  it("starts with at least 15 m of its lane ahead, so that it can stop at the end", () => {
    // Places to start are 0 m and 15 m along the lane of 20 m.
    const graph = graphOf([
      lane(
        [
          [80, 0],
          [100, 0],
        ],
        30,
        [],
        { to: 0 },
      ),
    ]);
    const rooms = Array.from({ length: 12 }, (_, seed) => {
      const npc = createNpcSimulation(graph, { seed, carRing: { ...CAR_RING, target: 1 } });
      npc.step(DT, alone({ x: 0, z: 0 }));
      return npc.states().cars[0]?.room ?? 0;
    });
    expect(Math.min(...rooms)).toBeGreaterThan(19);
  });
});

describe("traffic on the shipped map (REQ-026)", () => {
  const world = loadRealWorld();
  const groupOf = signalGroups(world.street.signalApproaches);

  // The places and seeds that locked up for good before this rule: links of 3 m to 9 m.
  it.each([
    [-2414, 717, 1],
    [-2414, 717, 6],
    [-257, 962, 5],
    // Streets that end just behind a node, at the edge of the Feldbergschule circle (REQ-069).
    [-1739, -1463, 2],
    [-1739, -1463, 3],
    [-2739, -1063, 3],
  ])(
    "no car stands longer than 60 s around (%i, %i), seed %i",
    (x, z, seed) => {
      let now = 0;
      const npc = createNpcSimulation(world.graph, {
        seed,
        trafficLightState: (node, heading) => {
          const group = groupOf(node, heading);
          const aspect = group === undefined ? "off" : carAspect(now, group);
          return aspect === "redAmber" ? "red" : aspect;
        },
        pedestrianRing: { ...PEDESTRIAN_RING, target: 0 },
      });
      const stood = new Map<number, number>();
      let longest = 0;
      for (let i = 0; i < 6 * 60 * 30; i++) {
        now = i * DT;
        npc.step(DT, alone({ x, z }));
        for (const { id, speed } of npc.cars) {
          const time = speed < 0.1 ? (stood.get(id) ?? 0) + DT : 0;
          stood.set(id, time);
          longest = Math.max(longest, time);
        }
      }
      expect(npc.cars).toHaveLength(10);
      expect(longest).toBeLessThan(60);
      // Six simulated minutes take more than the usual 5 s on a busy machine.
    },
    60_000,
  );

  it("crosses a red line only on a link too short to stand on, when it holds the junction", () => {
    let now = 0;
    const lights: TrafficLightState = (node, heading) => {
      const group = groupOf(node, heading);
      const aspect = group === undefined ? "off" : carAspect(now, group);
      return aspect === "redAmber" ? "red" : aspect;
    };
    const npc = createNpcSimulation(world.graph, {
      seed: 1,
      trafficLightState: lights,
      carRing: { ...CAR_RING, target: 14 },
      pedestrianRing: { ...PEDESTRIAN_RING, target: 0 },
    });
    const laneOf = (index: number) => world.graph.lanes[index] as Lane;
    const crossed = { green: 0, shortRed: 0, otherRed: 0 };
    for (let i = 0; i < 2 * 60 * 30; i++) {
      now = i * DT;
      const before = new Map(npc.cars.map(({ id, lane, reserved }) => [id, { lane, reserved }]));
      npc.step(DT, alone({ x: 164, z: -311 }));
      for (const { id, lane, variant } of npc.cars) {
        const was = before.get(id);
        if (!was || was.lane === lane || laneOf(was.lane).junction) continue;
        const line = laneOf(was.lane);
        const light = lights(
          world.graph.nodeIds[line.node] ?? -1,
          lanePose(line, line.length).heading,
        );
        const room = (CAR_SHAPES[variant]?.length ?? 0) + 2.5;
        if (light === "green") crossed.green++;
        else if (light === "red" && line.length < room && was.reserved !== undefined)
          crossed.shortRed++;
        else if (light === "red") crossed.otherRed++;
      }
    }
    expect(crossed.otherRed).toBe(0);
    expect(crossed.shortRed).toBeGreaterThan(0);
    expect(crossed.green).toBeGreaterThan(20);
  }, 60_000);
});
