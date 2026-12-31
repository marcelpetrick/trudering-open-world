// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-028: the small state machine of a traffic car (drive, follow, wait, pass, honk).
// When it honks is in horns.test.ts (REQ-078).
import { describe, expect, it } from "vitest";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { boxContact, type Box } from "../../../src/cars/collision";
import type { Pose, RoadGraph } from "../../../src/npc/graph";
import {
  BLOCKED_PASS_SECONDS,
  PASS_FREE_AHEAD,
  carPose,
  createCar,
  lightsOff,
  oppositeWidth,
  stepTraffic,
  viewAhead,
  type Obstacle,
  type TrafficCar,
  type TrafficInput,
} from "../../../src/npc/traffic";
import { graphOf, lane, straight } from "./fixtures";

const DT = 1 / 30;
const shape = CAR_SHAPES[0];
const half = shape.length / 2;
/** The player's car as the simulation reports it: a circle with its box. */
const PLAYER_RADIUS = 4.1 / 2;

/** Lane 0 runs north (towards -z) at x = 1.5; lane 1 runs south at x = -1.5. */
function twoWay(length = 400, width = 3): RoadGraph {
  return graphOf([
    lane(
      [
        [1.5, 0],
        [1.5, -length],
      ],
      50,
      [],
      { to: 0 },
    ),
    lane(
      [
        [1.5 - width, -length],
        [1.5 - width, 0],
      ],
      50,
      [],
      { to: 1 },
    ),
  ]);
}

function input(change: Partial<TrafficInput> = {}): TrafficInput {
  return { obstacles: [], trafficLightState: lightsOff, pick: () => 0, ...change };
}

function car(graph: RoadGraph, id: number, laneIndex: number, s: number, speed = 0) {
  return createCar(graph, { id, lane: laneIndex, s, speed, variant: 0, paint: 0 }, () => 0);
}

/** A crashed car: it stands for good. */
function wreck(graph: RoadGraph, id: number, laneIndex: number, s: number): TrafficCar {
  return { ...car(graph, id, laneIndex, s), stalled: Infinity };
}

function box(graph: RoadGraph, item: TrafficCar): Box {
  const pose = carPose(graph, item);
  return { ...pose, halfLength: half, halfWidth: shape.width / 2 };
}

/** The player's parked car on lane 0 of twoWay(), centred at distance s along it. */
function playerCar(s: number, speed = 0): Obstacle {
  return {
    x: 1.5,
    z: -s,
    radius: PLAYER_RADIUS,
    player: true,
    speed,
    box: { heading: Math.PI, halfLength: PLAYER_RADIUS, halfWidth: 0.9 },
  };
}

function run(
  graph: RoadGraph,
  cars: TrafficCar[],
  seconds: number,
  given: TrafficInput = input(),
  watch: (cars: TrafficCar[]) => void = () => undefined,
) {
  let live = cars;
  for (let step = 0; step < Math.round(seconds / DT); step++) {
    live = stepTraffic(graph, live, DT, given);
    watch(live);
  }
  return live;
}

/** A car standing 2 m behind a wreck whose centre is at s = 100 on lane 0. */
function queuedBehindWreck(graph: RoadGraph) {
  return { blocker: wreck(graph, 1, 0, 100), waiting: car(graph, 2, 0, 100 - 2 * half - 2) };
}

describe("traffic car states (REQ-028)", () => {
  it("drives on a free road and follows a slower car ahead", () => {
    const graph = straight(400, 50);
    const [alone] = run(graph, [car(graph, 1, 0, 0, 10)], 1);
    expect(alone?.state).toBe("drive");
    const leader = car(graph, 1, 0, 40, 6);
    const follower = car(graph, 2, 0, 20, 10);
    run(graph, [leader, follower], 1);
    expect(follower.state).toBe("follow");
    expect(leader.state).toBe("drive");
  });

  it("waits at a red light and in the queue behind it, without passing", () => {
    const graph = graphOf([
      lane(
        [
          [0, 0],
          [0, -60],
        ],
        50,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [0, -60],
          [0, -70],
        ],
        50,
        [],
        { j: 0 },
      ),
    ]);
    const first = car(graph, 1, 0, 50);
    const second = car(graph, 2, 0, 40);
    run(graph, [first, second], 8, input({ trafficLightState: () => "red" }));
    expect([first.state, second.state]).toEqual(["wait", "wait"]);
    expect([first.shift, second.shift]).toEqual([0, 0]);
  });

  it("waits behind a thrown wreck off its lane for 3 s, then passes it (REQ-039)", () => {
    const graph = twoWay();
    const thrown = (speed: number, heading = 0): Obstacle => ({
      x: 1.5,
      z: -100,
      radius: 2.25,
      speed,
      wreck: true,
      box: { heading, halfLength: 2.25, halfWidth: 0.9 },
    });
    const waiting = car(graph, 2, 0, 100 - 2.25 - half - 2);
    const cars = run(
      graph,
      [waiting],
      BLOCKED_PASS_SECONDS - 0.1,
      input({ obstacles: [thrown(0)] }),
    );
    expect([waiting.state, waiting.shift]).toEqual(["wait", 0]);
    run(graph, cars, 0.2, input({ obstacles: [thrown(0)] }));
    expect(waiting.state).toBe("pass");
    // While the wreck still slides, the car only waits behind it.
    const behind = car(graph, 3, 0, 100 - 2.25 - half - 2);
    run(graph, [behind], 2 * BLOCKED_PASS_SECONDS, input({ obstacles: [thrown(2)] }));
    expect([behind.state, behind.shift]).toEqual(["wait", 0]);
    // A wreck lying across the road blocks the opposite lane too: the car waits.
    const stuck = car(graph, 4, 0, 100 - 2.25 - half - 2);
    run(graph, [stuck], 2 * BLOCKED_PASS_SECONDS, input({ obstacles: [thrown(0, Math.PI / 2)] }));
    expect([stuck.state, stuck.shift]).toEqual(["wait", 0]);
  });

  it("waits behind a wreck for 3 s, not less, then passes on the opposite lane", () => {
    const graph = twoWay();
    const { blocker, waiting } = queuedBehindWreck(graph);
    let cars = run(graph, [blocker, waiting], BLOCKED_PASS_SECONDS - 0.1);
    expect(waiting.state).toBe("wait");
    expect(waiting.shift).toBe(0);
    cars = run(graph, cars, 0.2);
    expect(waiting.state).toBe("pass");
    let touched = false;
    let widest = 0;
    run(graph, cars, 20, input(), () => {
      widest = Math.max(widest, waiting.shift);
      if (boxContact(box(graph, waiting), box(graph, blocker))) touched = true;
    });
    // It moved over only as far as it needs: half of each car, the edge of its lane and a little room.
    expect(widest).toBeCloseTo(2.21, 2);
    expect(touched).toBe(false);
    expect(waiting.s).toBeGreaterThan(100 + 2 * half);
    expect(waiting.shift).toBe(0);
    expect(waiting.state).toBe("drive");
    expect(carPose(graph, waiting).x).toBeCloseTo(1.5, 9);
  });

  it("turns towards the lane it moves to while passing", () => {
    const graph = twoWay();
    const { blocker, waiting } = queuedBehindWreck(graph);
    let leftmost = 0;
    run(graph, [blocker, waiting], 6, input(), () => {
      // Lane 0 heads pi (north); steering left raises the heading above pi.
      leftmost = Math.max(leftmost, carPose(graph, waiting).heading - Math.PI);
    });
    expect(leftmost).toBeGreaterThan(0.05);
  });

  it(`waits while a car is within ${PASS_FREE_AHEAD} m ahead on the opposite lane`, () => {
    for (const [gap, passes] of [
      [PASS_FREE_AHEAD - 1, false],
      [PASS_FREE_AHEAD + 1, true],
    ] as const) {
      const graph = twoWay();
      const { blocker, waiting } = queuedBehindWreck(graph);
      waiting.blocked = BLOCKED_PASS_SECONDS;
      // The oncoming car drives on lane 1, `gap` metres from the waiting car's front bumper.
      const oncoming = car(graph, 3, 1, 400 - (waiting.s + 2 * half + gap), 1);
      run(graph, [blocker, waiting, oncoming], DT);
      expect(waiting.state).toBe(passes ? "pass" : "wait");
    }
  });

  it("waits behind a wreck when there is no opposite lane", () => {
    const graph = straight(400, 50);
    const blocker = wreck(graph, 1, 0, 100);
    const waiting = car(graph, 2, 0, 100 - 2 * half - 2);
    run(graph, [blocker, waiting], 8);
    expect([waiting.state, waiting.shift]).toEqual(["wait", 0]);
  });

  it("does not mistake a parallel lane travelling the same way for an opposite lane", () => {
    const graph = graphOf([
      lane(
        [
          [1.5, 0],
          [1.5, -400],
        ],
        50,
        [],
        { to: 0 },
      ),
      lane(
        [
          [4.5, 0],
          [4.5, -400],
        ],
        50,
        [],
        { to: 1 },
      ),
    ]);
    expect(oppositeWidth(graph, 0, 90)).toBeUndefined();
  });

  it("a driver who looks at the road does not change where the cars may pass (REQ-078)", () => {
    // The opposite lane is 2 m away at first and bends 9 m away for the last 100 m.
    const bent = () =>
      graphOf([
        lane(
          [
            [1.5, 0],
            [1.5, -400],
          ],
          50,
          [],
          { to: 0 },
        ),
        lane(
          [
            [-7.5, -400],
            [-7.5, -300],
            [-0.5, -290],
            [-0.5, 0],
          ],
          50,
          [],
          { to: 1 },
        ),
      ]);
    const graph = bent();
    const thing = { x: 1.5, z: -360, radius: 2, player: true };
    const seen = viewAhead(graph, [], car(graph, 1, 0, 340, 10), lightsOff, thing);
    expect(seen.thing?.gap).toBeCloseTo(20 - half - 2, 5);
    // There is no opposite lane near the player; the edge of the own lane counts.
    expect(seen.thing?.half()).toBe(1.3);
    expect(oppositeWidth(graph, 0, 90)).toBeCloseTo(2, 5);
    const early = viewAhead(bent(), [], car(graph, 1, 0, 40), lightsOff, { ...thing, z: -60 });
    expect(early.thing?.half()).toBeCloseTo(1, 5);
  });

  it("looks for the car ahead and the next line only when somebody asks (REQ-104)", () => {
    const ahead = (from: number, next: number[], to: number) =>
      lane(
        [
          [1.5, -from],
          [1.5, -from - 100],
        ],
        ...([50, next, { to }] as const),
      );
    const graph = graphOf([ahead(0, [1], 0), ahead(100, [], 1)]);
    const [own, other] = [car(graph, 1, 0, 40), car(graph, 2, 0, 60, 7)];
    let looks = 0;
    const cars = [own, other];
    const counted = new Proxy(cars, {
      get(target, name) {
        if (name === Symbol.iterator) looks += 1;
        return Reflect.get(target, name) as unknown;
      },
    });
    const seen = viewAhead(graph, counted, own, lightsOff);
    expect([seen.thing, looks]).toEqual([undefined, 0]);
    expect(seen.leader).toEqual({ car: other, gap: 20 - 2 * half });
    expect(looks).toBe(1);
    expect(seen.line).toEqual({ gap: 60 - half, light: "off" });
    // Nobody ahead, and a street that ends without a line.
    const last = viewAhead(graph, cars, car(graph, 3, 1, 40), lightsOff);
    expect([last.leader, last.line]).toEqual([undefined, undefined]);
  });

  it("waits when there is too little space beside a stalled car", () => {
    const graph = twoWay(400, 1.5);
    const { blocker, waiting } = queuedBehindWreck(graph);
    run(graph, [blocker, waiting], 5);
    expect([waiting.state, waiting.shift, waiting.pass]).toEqual(["wait", 0, undefined]);
  });

  it.each([
    ["an obstacle", 99, "wait"],
    ["its own reservation", 2, "pass"],
  ] as const)("responds to %s in the opposite lane", (_, owner, state) => {
    const graph = twoWay();
    const { blocker, waiting } = queuedBehindWreck(graph);
    const obstacle: Obstacle = { x: -1.5, z: -106, radius: 0.2, owner, keeps: "has" };
    run(graph, [blocker, waiting], 3.2, input({ obstacles: [obstacle] }));
    expect(waiting.state).toBe(state);
  });

  it("passes when somebody stands beside the opposite lane, but not on it", () => {
    const stateWith = (x: number) => {
      const graph = twoWay();
      const { blocker, waiting } = queuedBehindWreck(graph);
      run(graph, [blocker, waiting], 3.2, input({ obstacles: [{ x, z: -106, radius: 0.2 }] }));
      return waiting.state;
    };
    expect([stateWith(-1.5), stateWith(-6)]).toEqual(["wait", "pass"]);
  });

  it("passes a blocking vehicle whose optional speed is absent", () => {
    const graph = twoWay();
    const base = playerCar(50 + half + PLAYER_RADIUS + 2);
    const { speed, ...parked } = base;
    expect(speed).toBe(0);
    for (const obstacle of [parked, { ...parked, player: false, wreck: true }]) {
      const waiting = car(graph, 1, 0, 50);
      run(graph, [waiting], BLOCKED_PASS_SECONDS + 0.2, input({ obstacles: [obstacle] }));
      expect(waiting.state).toBe("pass");
    }
  });

  it("also goes round a wreck close to the end of its lane (REQ-028)", () => {
    const graph = twoWay(110);
    const { blocker, waiting } = queuedBehindWreck(graph);
    run(graph, [blocker, waiting], 8);
    expect([waiting.state, waiting.shift]).toEqual(["pass", expect.closeTo(2.21, 2)]);
  });

  it("an oncoming car brakes for a passing car and they never touch", () => {
    const graph = twoWay();
    const { blocker, waiting } = queuedBehindWreck(graph);
    // 60 m of free opposite lane when the pass starts; the oncoming car comes at 30 km/h.
    const oncoming = car(graph, 3, 1, 400 - (waiting.s + 2 * half + 75), 30 / 3.6);
    let touched = false;
    let slowest = Infinity;
    run(graph, [blocker, waiting, oncoming], 30, input(), () => {
      if (boxContact(box(graph, waiting), box(graph, oncoming))) touched = true;
      if (oncoming.s < 400 - 110) slowest = Math.min(slowest, oncoming.speed);
    });
    expect(touched).toBe(false);
    expect(slowest).toBeLessThan(30 / 3.6 - 1);
    expect(waiting.s).toBeGreaterThan(110);
    expect(oncoming.s).toBeGreaterThan(400 - 80);
  });

  it("shows the honk while it waits, until the time of the honk is over", () => {
    const graph = straight(400, 50);
    const waiting = { ...car(graph, 1, 0, 50), honking: 1 };
    const parked: Obstacle = { ...playerCar(50 + half + PLAYER_RADIUS + 2), x: 0, speed: 1 };
    run(graph, [waiting], 0.9, input({ obstacles: [parked] }));
    expect(waiting.state).toBe("honk");
    run(graph, [waiting], 0.2, input({ obstacles: [parked] }));
    expect(waiting.state).toBe("wait");
  });

  it("passes the player's parked car on a two-way road", () => {
    const graph = twoWay();
    const waiting = car(graph, 1, 0, 50);
    const parked = playerCar(50 + half + PLAYER_RADIUS + 2);
    const given = input({ obstacles: [parked] });
    run(graph, [waiting], BLOCKED_PASS_SECONDS + 0.2, given);
    expect(waiting.state).toBe("pass");
    run(graph, [waiting], 15, given);
    expect(waiting.s).toBeGreaterThan(-parked.z + PLAYER_RADIUS + half);
    expect(waiting.state).toBe("drive");
  });

  it("goes round the player's car at a red light only 3 s after green (REQ-078)", () => {
    // The bumper of the player is 11.9 m or 12.1 m before the line: they wait for the light, or not.
    for (const [before, waits] of [
      [11.9, true],
      [12.1, false],
    ] as const) {
      const graph = crossing();
      const at = 100 - before - PLAYER_RADIUS;
      const waiting = car(graph, 1, 0, at - PLAYER_RADIUS - half - 2);
      const obstacles = [playerCar(at)];
      const red = input({ obstacles, trafficLightState: () => "red" });
      const green = input({ obstacles, trafficLightState: () => "green" });
      run(graph, [waiting], 10, red);
      expect(waiting.pass === undefined).toBe(waits);
      if (!waits) continue;
      run(graph, [waiting], BLOCKED_PASS_SECONDS - 0.1, green);
      expect(waiting.pass).toBeUndefined();
      run(graph, [waiting], 0.2, green);
      expect(waiting.pass).toBeDefined();
    }
  });

  it("never passes the player's car while it still rolls, or the walker", () => {
    const graph = twoWay();
    const rolling = playerCar(50 + half + PLAYER_RADIUS + 2, 1);
    const walker: Obstacle = { x: 1.5, z: -(50 + half + 0.5 + 2), radius: 0.5, player: true };
    for (const blocker of [rolling, walker]) {
      const waiting = car(graph, 1, 0, 50);
      run(graph, [waiting], 8, input({ obstacles: [blocker] }));
      expect([waiting.state, waiting.shift]).toEqual(["wait", 0]);
    }
  });

  it("gives up a pass at the end of its lane and returns to it", () => {
    const graph = graphOf([
      lane(
        [
          [1.5, 0],
          [1.5, -200],
        ],
        50,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [1.5, -200],
          [1.5, -400],
        ],
        50,
        [],
        { to: 1 },
      ),
      lane(
        [
          [-1.5, -400],
          [-1.5, 0],
        ],
        50,
        [],
        { to: 2 },
      ),
    ]);
    const waiting = { ...car(graph, 1, 0, 150, 10), pass: { width: 3, until: 1000 }, shift: 3 };
    run(graph, [waiting], 8);
    expect(waiting.lane).toBe(1);
    expect(waiting.shift).toBe(0);
    expect(waiting.state).toBe("drive");
  });

  /** Two lanes north over a junction: 0 (100 m), the turn link 1 (10 m) and 2; 3 comes back. */
  function crossing(width = 3): RoadGraph {
    const north = (from: number, to: number) => [[1.5, -from] as const, [1.5, -to] as const];
    return graphOf([
      lane(north(0, 100), 30, [1], { to: 0 }),
      lane(north(100, 110), 30, [2], { j: 0 }),
      lane(north(110, 300), 30, [], { to: 1 }),
      lane(
        [
          [1.5 - width, -300],
          [1.5 - width, 0],
        ],
        30,
        [],
        { to: 2 },
      ),
      // From the side into the junction.
      lane(
        [
          [60, -105],
          [6, -105],
        ],
        30,
        [5],
        { to: 0 },
      ),
      lane(
        [
          [6, -105],
          [1.5, -110],
        ],
        30,
        [2],
        { j: 0 },
      ),
    ]);
  }
  /** A shoved car `right` metres to the right of lane 0, with its middle at z = -s. */
  const shoved = (s: number, right = 1.6, change: Partial<Obstacle> = {}): Obstacle => ({
    ...{ x: 1.5 + right, z: -s, radius: 2.1, speed: 0, wreck: true },
    box: { heading: Math.PI, halfLength: 2.1, halfWidth: 0.85 },
    ...change,
  });
  /** The boxes of a car and of a thing touch. */
  const touch = (graph: RoadGraph, item: TrafficCar, { x, z, box: shape }: Obstacle) =>
    boxContact(box(graph, item), { x, z, ...(shape as Omit<Box, "x" | "z">) }) !== undefined;

  /** Lets a car on lane 0 come to a thing and drive on; returns where it went. */
  function round(
    thing: Obstacle,
    change: Partial<TrafficInput> = {},
    { graph = crossing(), s = 60, others = [] as TrafficCar[], seconds = 30 } = {},
  ) {
    const item = car(graph, 1, 0, s, 5);
    const given = input({ obstacles: [thing], ...change });
    let [left, right, touched] = [0, 0, false];
    run(graph, [item, ...others], seconds, given, () => {
      left = Math.max(left, item.shift);
      right = Math.min(right, item.shift);
      touched ||= touch(graph, item, thing);
    });
    return { item, left, right, touched };
  }

  it.each([
    ["before the end of its lane", 92],
    ["at the end of its lane", 100],
    ["on the junction", 105],
    ["behind the junction", 113],
  ])("goes round a shoved car %s, only as far to the left as it must", (_, s) => {
    const { item, left, right, touched } = round(shoved(s));
    expect(touched).toBe(false);
    expect(item.lane).toBe(2);
    expect(item.s).toBeGreaterThan(20);
    // 1.3 m of its lane and half of the shoved car, less the 1.6 m that it lies aside.
    expect(left).toBeCloseTo(1.3 + 0.85 - 1.6 + 0.05, 6);
    expect([right, item.shift, item.pass]).toEqual([0, 0, undefined]);
  });

  it("starts from a junction lane too", () => {
    const graph = crossing();
    const thing = shoved(116);
    // It stands 2 m behind the thing, which lies 6 m along the next lane.
    const item = car(graph, 1, 1, 16 - 2.1 - half - 2);
    run(graph, [item], BLOCKED_PASS_SECONDS + 0.1, input({ obstacles: [thing] }));
    expect([item.lane, item.state]).toEqual([1, "pass"]);
    run(graph, [item], 10, input({ obstacles: [thing] }));
    expect(item.lane).toBe(2);
    expect([item.shift, item.pass]).toEqual([0, undefined]);
  });

  it("goes round on the right a little, when the thing lies on the left", () => {
    const { item, left, right, touched } = round(shoved(92, -1.75));
    expect(touched).toBe(false);
    expect(item.lane).toBe(2);
    expect(left).toBe(0);
    expect(right).toBeCloseTo(-0.45, 6);
    // On a wider road the left side is free too, but much farther to go.
    const wide = round(shoved(92, -1.75), {}, { graph: crossing(4) });
    expect([wide.left, wide.right]).toEqual([0, expect.closeTo(-0.45, 6)]);
    // Farther to the right is no road, so it needs the opposite lane.
    const farther = (width: number) => round(shoved(92, -0.9), {}, { graph: crossing(width) });
    expect(farther(3).left).toBeCloseTo(1.3 + 0.85 + 0.9 + 0.05, 6);
    expect(farther(2.5)).toMatchObject({ left: 0, right: 0, item: { lane: 0 } });
  });

  it("waits when the way is too narrow on both sides", () => {
    // It lies in the middle and across: 3.55 m are needed, and 3 m and 0.5 m are there.
    const { heading, halfLength, halfWidth } = {
      ...{ heading: 0 },
      halfLength: 2.1,
      halfWidth: 2.2,
    };
    const wide = shoved(92, 0, { box: { heading, halfLength, halfWidth } });
    const { item, left } = round(wide, {}, { graph: crossing(2.5) });
    expect([item.lane, left, item.state]).toEqual([0, 0, "wait"]);
  });

  it("looks for a way round everything that lies there, such as the pieces of a trunk", () => {
    const piece = (s: number, right: number): Obstacle =>
      shoved(s, right, { radius: 0.9, box: { heading: 0, halfLength: 0.9, halfWidth: 0.4 } });
    const pieces = [piece(92, 1.5), piece(94, 0.8), piece(96, 0.1)];
    const graph = crossing();
    const item = car(graph, 1, 0, 70, 5);
    let left = 0;
    run(graph, [item], 30, input({ obstacles: pieces }), () => {
      left = Math.max(left, item.shift);
      expect(pieces.some((one) => touch(graph, item, one))).toBe(false);
    });
    expect(left).toBeCloseTo(1.3 + 0.4 - 0.1 + 0.05, 6);
    expect(item.lane).toBe(2);
  });

  it("does not mind a thing that it has passed, one far ahead, nor its own way back", () => {
    const graph = crossing();
    const item = { ...car(graph, 1, 0, 92 - 2.1 - half - 2) };
    // Either of the others would need 1.2 m.
    const obstacles = [shoved(92), shoved(76, 1), shoved(116, 1)];
    run(graph, [item], BLOCKED_PASS_SECONDS + 0.2, input({ obstacles }));
    expect(item.pass?.width).toBeCloseTo(0.6, 6);
    // It comes to a second thing before it is back in the middle of its lane.
    const next = { ...car(graph, 2, 0, 92 - 2.1 - half - 2), shift: 0.4, blocked: 3 };
    run(graph, [next], DT, input({ obstacles: [shoved(92)] }));
    expect(next.pass?.width).toBeCloseTo(0.6, 6);
  });

  it("does not start over a stop line at a red light, and does not claim the junction", () => {
    const red: Partial<TrafficInput> = { trafficLightState: () => "red" };
    const { item, left } = round(shoved(97), red);
    expect([item.lane, left, item.reserved]).toEqual([0, 0, undefined]);
    // The thing is far enough before the line: it passes, comes back to its lane and waits there.
    const early = round(shoved(80), red);
    expect(early.left).toBeCloseTo(0.6, 6);
    expect(early.item).toMatchObject({ lane: 0, shift: 0, pass: undefined, state: "wait" });
    expect(early.item.s).toBeGreaterThan(90);
  });

  it("claims the junction before it goes round a thing at the stop line", () => {
    const graph = crossing();
    const item = car(graph, 1, 0, 97 - 2.1 - half - 2);
    run(graph, [item], BLOCKED_PASS_SECONDS + 0.2, input({ obstacles: [shoved(97)] }));
    expect(item).toMatchObject({ state: "pass", reserved: 0 });
  });

  it("waits for somebody on the free side and for a car there", () => {
    const person: Obstacle = { x: 0.2, z: -92, radius: 0.3 };
    const graph = crossing();
    const waiting = car(graph, 1, 0, 80);
    const given = { obstacles: [shoved(92), person] };
    run(graph, [waiting], 10, input(given));
    expect([waiting.state, waiting.shift]).toEqual(["wait", 0]);

    // An oncoming car that comes near keeps it back; one that has gone by does not.
    for (const [gap, state] of [
      [PASS_FREE_AHEAD - 1, "wait"],
      [PASS_FREE_AHEAD + 1, "pass"],
    ] as const) {
      const narrow = crossing(2);
      const item = car(narrow, 1, 0, 92 - 2.1 - half - 2);
      item.blocked = BLOCKED_PASS_SECONDS;
      const rolling = car(narrow, 2, 3, 300 - item.s - 2 * half - gap, 1);
      run(narrow, [item, rolling], DT, input({ obstacles: [shoved(92)] }));
      expect([gap, item.state]).toEqual([gap, state]);
    }
  });

  it("goes past a car that has broken down in the junction, too, and does not touch it (REQ-028)", () => {
    const graph = crossing();
    const [item, other] = [car(graph, 1, 0, 60, 5), wreck(graph, 2, 5, 2)];
    let touched = false;
    run(graph, [item, other], 30, input({ obstacles: [shoved(97)] }), () => {
      touched ||= boxContact(box(graph, item), box(graph, other)) !== undefined;
    });
    expect([item.lane, touched]).toEqual([2, false]);
  });

  /** What a car on lane 0 does, whose bumper is `gap` m from an oncoming vehicle of the player. */
  function meets(gap: number, speed: number, change: Partial<Obstacle> = {}, turn = 0) {
    const graph = crossing();
    const item = car(graph, 1, 0, 92 - 2.1 - half - 2);
    item.blocked = BLOCKED_PASS_SECONDS;
    const size = { halfLength: PLAYER_RADIUS, halfWidth: 0.9 };
    const other = (moved: number): Obstacle => ({
      ...{ x: -1.5, z: -(item.s + half + gap + PLAYER_RADIUS) + moved, radius: PLAYER_RADIUS },
      ...{ player: true, speed, box: { heading: turn, ...size } },
      ...change,
    });
    // In the middle of its lane, so the car needs 2.2 m of the opposite one.
    const thing = shoved(92, 0);
    run(graph, [item], DT, input({ obstacles: [thing, other(0)] }));
    const first = item.state;
    let touched = false;
    for (let step = 1; step < 15 / DT; step++) {
      const there = other(speed * Math.cos(turn) * step * DT);
      run(graph, [item], DT, input({ obstacles: [thing, there] }));
      touched ||= touch(graph, item, there);
    }
    return { first, touched, lane: item.lane };
  }

  it.each([
    ["the player", {}],
    ["the police car", { player: false }],
  ])("does not pull out in front of %s, who comes towards it at 50 km/h", (_, who) => {
    for (const gap of [15, 39, 60, 90]) {
      const met = meets(gap, 50 / 3.6, who);
      // It drives on once the other one has gone by.
      expect({ gap, ...met }).toEqual({ gap, first: "wait", touched: false, lane: 2 });
    }
    expect(meets(130, 50 / 3.6, who)).toEqual({ first: "pass", touched: false, lane: 2 });
  });

  /**
   * What a car does that stands behind a thing at the end of lane 0, 25 m before a junction where its
   * way turns off to the right. The next lane ends after 40 m, so its route ends there. The player
   * comes over the junction and past it, `away` m from it at first.
   */
  function meetsAtTurn(away: number, kmh: number, change: Partial<Obstacle> = {}) {
    const graph = graphOf([
      lane([[1.5, 0], [1.5, -100]] as const, 30, [1], { to: 0 }), // prettier-ignore
      lane([[1.5, -100], [6, -105]] as const, 30, [2], { j: 0 }), // prettier-ignore
      lane([[6, -105], [46, -105]] as const, 30, [], { to: 1 }), // prettier-ignore
      lane([[-1.5, -900], [-1.5, 0]] as const, 30, [], { to: 2 }), // prettier-ignore
    ]);
    const item = car(graph, 1, 0, 75 - 2.1 - half - 2);
    item.blocked = BLOCKED_PASS_SECONDS;
    const thing = shoved(75, 0);
    const size = { halfLength: PLAYER_RADIUS, halfWidth: 0.9 };
    const other = (time: number): Obstacle => ({
      ...{ x: -1.5, z: -item.s - away, radius: PLAYER_RADIUS },
      ...{ player: true, speed: kmh / 3.6, box: { heading: 0, ...size } },
      ...change,
      ...(time > 0 && { z: from + (kmh / 3.6) * time }),
    });
    const from = other(0).z;
    let live = run(graph, [item], DT, input({ obstacles: [thing, other(0)] }));
    const first = item.state;
    let touched = false;
    for (let step = 1; step < 40 / DT && live.length > 0; step++) {
      const there = other(step * DT);
      live = run(graph, live, DT, input({ obstacles: [thing, there] }));
      touched ||= live.length > 0 && touch(graph, item, there);
    }
    return { first, touched, gone: live.length === 0 };
  }

  it.each([
    ["the player", {}],
    ["the police car", { player: false }],
  ])("sees %s beyond the end of its route and where its way turns off", (_, who) => {
    for (const [away, kmh] of [
      [75, 50],
      [95, 50],
      [115, 50],
      [150, 100],
      [200, 100],
      [400, 200],
    ] as const) {
      const met = meetsAtTurn(away, kmh, who);
      expect({ away, kmh, ...met }).toEqual({
        ...{ away, kmh },
        ...{ first: "wait", touched: false, gone: true },
      });
    }
    // Far enough away, it goes first.
    for (const [away, kmh] of [
      [160, 50],
      [300, 100],
    ] as const) {
      expect(meetsAtTurn(away, kmh, who)).toEqual({ first: "pass", touched: false, gone: true });
    }
  });

  it("allows for the time that it needs on a street with a limit of 7 km/h", () => {
    const outcome = (kmh: number, away: number) => {
      const graph = graphOf([
        lane([[1.5, 0], [1.5, -300]] as const, kmh, [], { to: 0 }), // prettier-ignore
        lane([[-1.5, -300], [-1.5, 0]] as const, kmh, [], { to: 1 }), // prettier-ignore
      ]);
      const item = car(graph, 1, 0, 92 - 2.1 - half - 2);
      item.blocked = BLOCKED_PASS_SECONDS;
      const from = item.s + away;
      const player = (time: number): Obstacle => ({
        ...{ ...playerCar(from - (50 / 3.6) * time, 50 / 3.6), x: -1.5 },
        box: { heading: 0, halfLength: PLAYER_RADIUS, halfWidth: 0.9 },
      });
      const thing = shoved(92, 0);
      let first = "";
      let touched = false;
      for (let step = 0; step < 14 / DT; step++) {
        run(graph, [item], DT, input({ obstacles: [thing, player(step * DT)] }));
        if (step === 0) first = item.state;
        touched ||= touch(graph, item, player(step * DT));
      }
      return [first, touched];
    };
    // At 30 km/h it is back after 7 s, here only after 10 s.
    expect([outcome(30, 140), outcome(7, 140)]).toEqual([
      ["pass", false],
      ["wait", false],
    ]);
    expect(outcome(7, 180)).toEqual(["pass", false]);
  });

  it("does not wait for those who drive away, stand far off or are on foot", () => {
    const first = (kmh: number, change: Partial<Obstacle> = {}) =>
      meetsAtTurn(95, kmh, change).first;
    expect([first(50), first(-50), first(0), first(1.7)]).toEqual(["wait", "pass", "pass", "pass"]);
    expect(first(50, { box: undefined } as unknown as Partial<Obstacle>)).toBe("pass");
    // Streets wind. So one on another street counts, wherever it heads, and on the street of the
    // car one that turns off.
    const heads = (x: number, z: number, turn = 0) => {
      const heading = Math.atan2(x - 1.5, z + (75 - 2.1 - half - 2)) + turn;
      const box = { heading, halfLength: PLAYER_RADIUS, halfWidth: 0.9 };
      return first(50, { x, z, box });
    };
    expect([heads(9.4, -130), heads(9.6, -130)]).toEqual(["pass", "wait"]);
    const [less, more] = [(14 * Math.PI) / 180, (16 * Math.PI) / 180];
    expect([heads(1.5, -130, less), heads(1.5, -130, more)]).toEqual(["pass", "wait"]);
    expect([heads(1.5, -130, -less), heads(1.5, -130, -more)]).toEqual(["pass", "wait"]);
  });

  it("does not wait for the oncoming player when it stays on its own side of the road", () => {
    const right = (kmh: number) => {
      const graph = crossing();
      const item = car(graph, 1, 0, 92 - 2.1 - half - 2);
      item.blocked = BLOCKED_PASS_SECONDS;
      const player = { ...playerCar(item.s + 50, kmh / 3.6), x: -1.5 };
      const box = { heading: 0, halfLength: PLAYER_RADIUS, halfWidth: 0.9 };
      run(graph, [item], DT, input({ obstacles: [shoved(92, -1.75), { ...player, box }] }));
      return [item.state, item.pass?.width];
    };
    expect(right(50)).toEqual(["pass", expect.closeTo(-0.45, 6)]);
  });

  it("looks as far ahead for a slow player as for traffic, and for one who reverses", () => {
    const first = (gap: number, speed: number, turn = 0) => meets(gap, speed, {}, turn).first;
    expect([first(PASS_FREE_AHEAD - 1, 1), first(PASS_FREE_AHEAD + 1, 1)]).toEqual([
      "wait",
      "pass",
    ]);
    expect([first(30, -5, Math.PI), first(30, 5, Math.PI)]).toEqual(["wait", "pass"]);
  });

  it("waits for a car that slides on the free side, whichever way it points", () => {
    const slides = (speed: number) => meets(30, speed, { player: false, wreck: true }, Math.PI);
    expect([slides(5).first, slides(0).first]).toEqual(["wait", "pass"]);
  });

  it.each([
    ["the player", {}],
    ["the police car", { player: false }],
  ])("does not wait for %s, who stands behind the place where it turns back", (_, who) => {
    // It is back in its lane 21 m ahead of its bumper at the latest.
    expect(meets(30, 0, who)).toMatchObject({ first: "pass", lane: 2 });
    expect(meets(30, 0.4, who).first).toBe("pass");
  });

  it("leaves the lane a little farther on a narrow road, which is wider than its two lanes", () => {
    // 1.35 m are needed; the lanes are 0.6 m apart.
    expect(round(shoved(92, 0.85), {}, { graph: crossing(0.6) }).left).toBeCloseTo(1.35, 6);
    expect(round(shoved(92, 0.75), {}, { graph: crossing(0.6) }).left).toBe(0);
  });

  it("goes past an oncoming car that stands clear of it, or that it does not come nearer to", () => {
    const beside = (width: number, right: number) => {
      const graph = crossing(width);
      const item = car(graph, 1, 0, 92 - 2.1 - half - 2);
      // Beside the thing itself: farther on the rear of the car would swing out as it turns back.
      const standing = wreck(graph, 2, 3, 300 - 92);
      const obstacles = [shoved(92, right)];
      run(graph, [item, standing], BLOCKED_PASS_SECONDS + 0.2, input({ obstacles }));
      return item.state;
    };
    // 0.6 m to the left leave 1.9 m, or 1.7 m, between the middles of the two cars.
    expect([beside(2.5, 1.6), beside(2.3, 1.6)]).toEqual(["pass", "wait"]);
    // The real widths count: these two need 1.77 m.
    expect([beside(2.4, 1.58), beside(2.4, 1.56)]).toEqual(["pass", "wait"]);
    // To the right it only gets farther away.
    expect(beside(1.2, -1.75)).toBe("pass");
    // On a road this narrow the two cars meet closer than their width on their own lanes too, and beside the
    // thing they would come nearer still.
    expect(beside(1.7, 1.6)).toBe("wait");
  });

  it("does not wait for the car that queues close behind it", () => {
    const graph = crossing();
    const item = car(graph, 1, 0, 92 - 2.1 - half - 2);
    // On a bend the boxes of the two overlap a little, measured along the lane.
    const behind = car(graph, 2, 0, item.s - 2 * half + 0.1);
    run(graph, [item, behind], BLOCKED_PASS_SECONDS + 0.2, input({ obstacles: [shoved(92)] }));
    expect([item.state, behind.state]).toEqual(["pass", "wait"]);
  });

  it("waits for a car that stands across with its nose on the free side", () => {
    const state = (nose: number) => {
      const graph = graphOf([
        lane([[1.5, 0], [1.5, -300]] as const, 30, [], { to: 0 }), // prettier-ignore
        lane([[-60, -92], [2, -92]] as const, 30, [], { to: 1 }), // prettier-ignore
      ]);
      const item = car(graph, 1, 0, 92 - 2.1 - half - 2);
      const across = wreck(graph, 2, 1, 60 + nose - half);
      run(
        graph,
        [item, across],
        BLOCKED_PASS_SECONDS + 0.2,
        input({ obstacles: [shoved(92, 1.75)] }),
      );
      return item.state;
    };
    // It moves 0.45 m, so its left side comes to x = 0.19.
    expect([state(0.1), state(0.2)]).toEqual(["pass", "wait"]);
  });

  it("does not let a car that is stuck on a junction stop those whose way is clear", () => {
    // Two roads over one junction, 6 m apart. The car on the first is stuck behind a wide thing.
    const road = (x: number, first: number, node: number) => [
      lane([[x, 0], [x, -100]] as const, 30, [first + 1], { to: 0 }), // prettier-ignore
      lane([[x, -100], [x, -120]] as const, 30, [first + 2], { j: 0 }), // prettier-ignore
      lane([[x, -120], [x, -300]] as const, 30, [], { to: node }), // prettier-ignore
    ];
    const come = (x: number, queue = false) => {
      const graph = graphOf([...road(0, 0, 1), ...road(x, 3, 2)]);
      const stuck = { ...car(graph, 1, 1, 8 - half), reserved: queue ? undefined : 0 };
      const behind = { ...car(graph, 3, 0, 100 + stuck.s - 2 * half - 2), reserved: 0 };
      // It lies between x = -3.4 and 0.4.
      const wide = { heading: 0, halfLength: 2.1, halfWidth: 1.9 };
      const obstacles = [shoved(112, 0, { x: -1.5, box: wide })];
      const other = car(graph, 2, 3, 80, 5);
      const all = queue ? [stuck, behind, other] : [stuck, other];
      const cars = run(graph, all, 7, input({ obstacles }));
      expect(other.lane).toBe(3);
      run(graph, cars, 15, input({ obstacles }));
      expect(stuck).toMatchObject({ lane: 1, state: "wait" });
      return other.lane;
    };
    expect(come(6)).toBe(5);
    // The claim of a car that queues behind the stuck one does not hold them either.
    expect(come(6, true)).toBe(5);
    // Two cars of 1.72 m need 1.77 m from middle to middle.
    expect([come(1.8), come(1.7)]).toEqual([5, 3]);
    // Here it would drive into the stuck car, but not into the thing.
    expect(come(1.5)).toBe(3);
  });

  it("goes past a car that is stuck beside its rear end and holds the junction ahead", () => {
    // Two lanes come together at one junction; the ways after it lie apart.
    const graph = graphOf([
      lane([[0, 0], [0, -100]] as const, 30, [1], { to: 0 }), // prettier-ignore
      lane([[0, -100], [0, -120]] as const, 30, [2], { j: 0 }), // prettier-ignore
      lane([[0, -120], [0, -300]] as const, 30, [], { to: 1 }), // prettier-ignore
      lane([[-12, 0], [-1.5, -90], [-1.5, -100]] as const, 30, [4], { to: 0 }), // prettier-ignore
      lane([[-1.5, -100], [-30, -120]] as const, 30, [5], { j: 0 }), // prettier-ignore
      lane([[-30, -120], [-60, -300]] as const, 30, [], { to: 2 }), // prettier-ignore
    ]);
    const other = car(graph, 2, 0, 100 - half - 2);
    // Its middle is farther back than that of the other car, and nearer to its way than the cars are wide.
    const stuck = { ...car(graph, 1, 3, 90), reserved: 0, blocked: 4 };
    const at = carPose(graph, stuck);
    expect([at.z > carPose(graph, other).z, Math.abs(at.x) < shape.width]).toEqual([true, true]);
    // A thing as wide as the road stands before the stuck car only.
    const wide = { heading: 0, halfLength: 0.5, halfWidth: 4 };
    const obstacles = [shoved(-at.z + half + 1.5, 0, { x: -5.2, box: wide })];
    run(graph, [stuck, other], 20, input({ obstacles }));
    expect(stuck.lane).toBe(3);
    expect(other.lane).toBe(2);
  });

  it("turns the short way round when it looks for walls on a turning place", () => {
    // Up to z = -40 and back, 6 m to the side.
    const graph = graphOf([
      lane([[0, 0], [0, -40]] as const, 30, [1], { to: 0 }), // prettier-ignore
      lane([[0, -40], [-3, -44], [-6, -40]] as const, 10, [2], { j: 0 }), // prettier-ignore
      lane([[-6, -40], [-6, 0]] as const, 30, [], { to: 1 }), // prettier-ignore
    ]);
    const turns: number[] = [];
    const headings: number[] = [];
    const wall = (from: Pose, to: Pose) => {
      turns.push(Math.abs(to.heading - from.heading));
      headings.push(Math.cos(to.heading));
      return undefined;
    };
    const item = car(graph, 1, 0, 40 - half - 4);
    const obstacles = [shoved(40, 1.6, { x: 1.6 })];
    run(graph, [item], BLOCKED_PASS_SECONDS + 0.2, input({ obstacles, wall }));
    expect(item.state).toBe("pass");
    // It looks at the way north and back south, and never turns by more than a little at once.
    expect([Math.min(...headings) < -0.9, Math.max(...headings) > 0.7]).toEqual([true, true]);
    expect(Math.max(...turns)).toBeLessThan(1);
  });

  it("leaves room to come back before a car that stands on the other lane", () => {
    const lane1 = (gap: number) => {
      const graph = crossing(2);
      const item = car(graph, 1, 0, 92 - 2.1 - half - 2);
      // Its bumper is `gap` metres behind the place where the car turns back.
      const back = 92 + 2.1 + 3 + 2 * half;
      const standing = wreck(graph, 2, 3, 300 - back - gap - half);
      run(graph, [item, standing], BLOCKED_PASS_SECONDS + 0.2, input({ obstacles: [shoved(92)] }));
      return item.state;
    };
    expect([lane1(2.3), lane1(2.5)]).toEqual(["wait", "pass"]);
  });

  it("does not go round into a wall, a tree or another parked car", () => {
    const tested: number[] = [];
    const wall = (free: boolean) => (_: Pose, to: Pose) => {
      tested.push(to.x, to.z);
      // Only the middle of its own lane is free.
      return free || Math.abs(to.x - 1.5) < 0.1 ? undefined : {};
    };
    expect(round(shoved(92), { wall: wall(false) }).item.lane).toBe(0);
    tested.length = 0;
    expect(round(shoved(92), { wall: wall(true) }).item.lane).toBe(2);
    // It looks along the whole way beside the thing.
    expect(Math.min(...tested.filter((_, i) => i % 2 === 0))).toBeCloseTo(0.9, 6);
    expect(Math.min(...tested.filter((_, i) => i % 2 === 1))).toBeLessThan(-92 - 2.1 - half);
  });

  it("is deterministic: the same start gives the same states and places", () => {
    const outcome = () => {
      const graph = twoWay();
      const { blocker, waiting } = queuedBehindWreck(graph);
      const states: string[] = [];
      run(graph, [blocker, waiting], 12, input(), () => states.push(waiting.state));
      return { states, s: waiting.s, shift: waiting.shift };
    };
    expect(outcome()).toEqual(outcome());
  });
});
