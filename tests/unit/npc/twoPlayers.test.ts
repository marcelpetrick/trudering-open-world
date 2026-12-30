// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the traffic and the people around two players: each has their own ring, the limits are those
// of one city, and nobody vanishes where one of the two looks. In both orders of the list.
import { describe, expect, it } from "vitest";
import { createNpcSimulation, type NpcOptions, type NpcView } from "../../../src/npc/simulation";
import { carPose } from "../../../src/npc/traffic";
import { pedestrianPose } from "../../../src/npc/pedestrians";
import { town } from "./fixtures";

const DT = 1 / 60;
const graph = town();
const RED = { who: { id: 0 } };
const BLUE = { who: { id: 1 } };
type Spot = readonly [x: number, z: number];
type Order = "red first" | "blue first";
const ORDERS: readonly Order[] = ["red first", "blue first"];

function view(order: Order, red: Spot, blue: Spot, more: Omit<NpcView, "players"> = {}): NpcView {
  const both = [
    { ...RED, x: red[0], z: red[1] },
    { ...BLUE, x: blue[0], z: blue[1] },
  ];
  return { players: order === "red first" ? both : both.reverse(), ...more };
}

function city(options: NpcOptions = {}) {
  const npc = createNpcSimulation(graph, {
    seed: 4,
    carRing: { min: 60, max: 180, despawn: 200, target: 20 },
    pedestrianRing: { min: 60, max: 180, despawn: 200, target: 40 },
    ...options,
  });
  const run = (seconds: number, now: NpcView, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      npc.step(DT, now);
      each?.();
    }
  };
  const near = ([x, z]: Spot, reach = 201) => ({
    cars: npc.cars.filter((car) => {
      const pose = carPose(graph, car);
      return Math.hypot(pose.x - x, pose.z - z) < reach;
    }),
    people: npc.pedestrians.filter((one) => {
      const pose = pedestrianPose(graph.walk, one);
      return Math.hypot(pose.x - x, pose.z - z) < reach;
    }),
  });
  return { npc, run, near };
}

const WEST: Spot = [-400, 0];
const EAST: Spot = [400, 0];

describe.each(ORDERS)("REQ-104 two players in one city, %s", (order) => {
  it("a car near blue drives on while red is 800 m away", () => {
    const { run, near } = city();
    run(5, view(order, WEST, EAST));
    const before = near(EAST).cars.map((car) => ({ id: car.id, ...carPose(graph, car) }));
    expect(before.length).toBeGreaterThan(4);
    run(2, view(order, WEST, EAST));
    const moved = near(EAST).cars.filter((car) => {
      const was = before.find(({ id }) => id === car.id);
      const { x, z } = carPose(graph, car);
      return was && Math.hypot(x - was.x, z - was.z) > 5;
    });
    expect(moved.length).toBeGreaterThan(4);
  });

  it("each has half of the cars and people while they are apart, and the limit holds", () => {
    const { npc, run, near } = city();
    run(1, view(order, WEST, EAST));
    for (const side of [WEST, EAST]) {
      expect(near(side).cars).toHaveLength(10);
      expect(near(side).people).toHaveLength(20);
    }
    run(40, view(order, WEST, EAST), () => {
      expect(npc.cars.length).toBeLessThanOrEqual(20);
      expect(npc.pedestrians.length).toBeLessThanOrEqual(40);
    });
  });

  it("together they have the whole, not twice as much", () => {
    const { npc, run } = city();
    run(20, view(order, [0, 0], [10, 0]), () => {
      expect(npc.cars.length).toBeLessThanOrEqual(20);
      expect(npc.pedestrians.length).toBeLessThanOrEqual(40);
    });
    expect(npc.cars.length).toBeGreaterThan(17);
    expect(npc.pedestrians.length).toBeGreaterThan(30);
  });

  it("when they part, a car goes only far from both and in no view, and nobody goes at once", () => {
    const { npc, run, near } = city();
    const looks = (x: number, z: number) => Math.hypot(x, z) < 90;
    run(20, view(order, [0, 0], [10, 0]));
    let before = new Map(npc.cars.map((car) => [car.id, carPose(graph, car)]));
    /** How far each car that went was from the nearer player (m), and how many went in one step. */
    const ways: number[] = [];
    let most = 0;
    run(60, view(order, [0, 0], EAST, { canSee: looks }), () => {
      const here = new Set(npc.cars.map(({ id }) => id));
      const gone = [...before].flatMap(([id, pose]) => (here.has(id) ? [] : [pose]));
      for (const { x, z } of gone) {
        expect(looks(x, z)).toBe(false);
        ways.push(Math.min(Math.hypot(x, z), Math.hypot(x - EAST[0], z - EAST[1])));
      }
      most = Math.max(most, gone.length);
      expect(npc.cars.length).toBeLessThanOrEqual(20);
      before = new Map(npc.cars.map((car) => [car.id, carPose(graph, car)]));
    });
    expect(ways.length).toBeGreaterThan(4);
    // Less than one step of a fast car before the 200 m.
    expect(Math.min(...ways)).toBeGreaterThan(199);
    expect(most).toBeLessThanOrEqual(2);
    expect(near([0, 0]).cars.length).toBeLessThanOrEqual(11);
    expect(near(EAST).cars.length).toBeGreaterThan(5);
  });
});

it("REQ-104 the order of the list changes nothing", () => {
  const [one, two] = ORDERS.map((order) => {
    const { npc, run } = city();
    run(10, view(order, WEST, EAST));
    run(10, view(order, [0, 0], [100, 0]));
    return JSON.stringify(npc.states());
  });
  expect(two).toBe(one);
});
