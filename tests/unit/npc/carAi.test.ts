// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-028: the small state machine of a traffic car (drive, follow, wait, pass, honk).
import { describe, expect, it } from "vitest";
import { CAR_SHAPES } from "../../../src/npc/carShapes";
import { boxContact, type Box } from "../../../src/npc/collision";
import type { RoadGraph } from "../../../src/npc/graph";
import {
  BLOCKED_PASS_SECONDS,
  HONK_AFTER_SECONDS,
  PASS_FREE_AHEAD,
  carPose,
  createCar,
  lightsOff,
  oppositeWidth,
  stepTraffic,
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
    // It moved over to the opposite lane (3 m to the left), went by and came back.
    expect(widest).toBeCloseTo(3, 1);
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
      // The oncoming car stands on lane 1, `gap` metres from the waiting car's front bumper.
      const oncomingZ = -(waiting.s + 2 * half + gap);
      const oncoming = wreck(graph, 3, 1, 400 + oncomingZ);
      run(graph, [blocker, waiting, oncoming], 5);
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
    const obstacle = { x: -1.5, z: -110, radius: 0.2, owner };
    run(graph, [blocker, waiting], 3.2, input({ obstacles: [obstacle] }));
    expect(waiting.state).toBe(state);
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

  it("waits when the wreck stands too close to the end of its lane to pass", () => {
    const graph = twoWay(110);
    const { blocker, waiting } = queuedBehindWreck(graph);
    run(graph, [blocker, waiting], 8);
    expect([waiting.state, waiting.shift]).toEqual(["wait", 0]);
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

  it(`honks once when the player blocks it for more than ${HONK_AFTER_SECONDS} s`, () => {
    const graph = straight(400, 50);
    const waiting = car(graph, 1, 0, 50);
    const honks: number[] = [];
    // The player's parked car centre on the lane, 2 m ahead of the bumper.
    const parked: Obstacle = { ...playerCar(50 + half + PLAYER_RADIUS + 2), x: 0 };
    const given = input({ obstacles: [parked], onHonk: (item) => honks.push(item.id) });
    let cars = run(graph, [waiting], HONK_AFTER_SECONDS - 0.1, given);
    expect(honks).toEqual([]);
    expect(waiting.state).toBe("wait");
    cars = run(graph, cars, 0.2, given);
    expect(honks).toEqual([1]);
    expect(waiting.state).toBe("honk");
    run(graph, cars, 8, given);
    expect(honks).toEqual([1]);
    expect(waiting.state).toBe("wait");
  });

  it("does not honk at people who are not the player, nor at a wreck", () => {
    const graph = straight(400, 50);
    const honks: number[] = [];
    const person: Obstacle = { x: 0, z: -(50 + half + 0.3 + 2), radius: 0.3 };
    const waiting = car(graph, 1, 0, 50);
    run(graph, [waiting], 5, input({ obstacles: [person], onHonk: () => honks.push(1) }));
    const blocker = wreck(graph, 2, 0, 100);
    run(graph, [blocker, car(graph, 3, 0, 100 - 2 * half - 2)], 5, input());
    expect(honks).toEqual([]);
    expect(waiting.state).toBe("wait");
  });

  it("passes the player's parked car on a two-way road after honking", () => {
    const graph = twoWay();
    const waiting = car(graph, 1, 0, 50);
    const honks: number[] = [];
    const parked = playerCar(50 + half + PLAYER_RADIUS + 2);
    const given = input({ obstacles: [parked], onHonk: (item) => honks.push(item.id) });
    run(graph, [waiting], BLOCKED_PASS_SECONDS + 0.2, given);
    expect(honks).toEqual([1]);
    expect(waiting.state).toBe("pass");
    run(graph, [waiting], 15, given);
    expect(waiting.s).toBeGreaterThan(-parked.z + PLAYER_RADIUS + half);
    expect(waiting.state).toBe("drive");
  });

  it("honks at, but never passes, the player's car while it still rolls, or the walker", () => {
    const graph = twoWay();
    const rolling = playerCar(50 + half + PLAYER_RADIUS + 2, 1);
    const walker: Obstacle = { x: 1.5, z: -(50 + half + 0.5 + 2), radius: 0.5, player: true };
    for (const blocker of [rolling, walker]) {
      const waiting = car(graph, 1, 0, 50);
      const honks: number[] = [];
      run(graph, [waiting], 8, input({ obstacles: [blocker], onHonk: () => honks.push(1) }));
      expect(honks).toEqual([1]);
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
