// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { outOfBodies } from "../../../src/game/bodies";
import { pedestrianPose } from "../../../src/npc/pedestrians";
import { createNpcSimulation } from "../../../src/npc/simulation";
import {
  CAR_RING,
  PEDESTRIAN_RING,
  chooseSlot,
  createSlotGrid,
  laneSlots,
  slotsInRing,
  walkSlots,
  type Slot,
} from "../../../src/npc/spawn";
import { carPose, halfLength as carHalfLength, type TrafficCar } from "../../../src/npc/traffic";
import { mixSeed } from "../../../src/rng";
import { alone, type ViewOfOne } from "./alone";
import { NEAR_CARS, graphOf, lane, town } from "./fixtures";

const graph = town();
/** Half of the streets of the town have a limit of 50 km/h: main streets. */
const isMain = ({ lane: index }: TrafficCar) => (graph.lanes[index]?.speed ?? 0) > 40 / 3.6;
const ALONG = CAR_RING.along ?? CAR_RING;
/** Longer than the spawn period, so the ring is checked in one step. */
const SPAWN_TICK = 1.5;
const view = (x = 0, z = 0, change: Partial<ViewOfOne> = {}): ViewOfOne => ({ x, z, ...change });

describe("spawn slots", () => {
  it("lie on approach lanes and on walking paths that are not crossings", () => {
    const junctionGraph = graphOf([
      lane(
        [
          [0, 0],
          [0, -20],
          [20, -20],
        ],
        30,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [20, -20],
          [25, -20],
        ],
        30,
        [],
        { j: 0 },
      ),
    ]);
    expect(laneSlots(junctionGraph, 15)).toEqual([
      { x: 0, z: 0, ref: 0, at: 0 },
      { x: 0, z: -15, ref: 0, at: 15 },
      { x: 10, z: -20, ref: 0, at: 30 },
    ]);
    const walkOnly = graphOf([], { xz: [0, 0, 200, 0, 200, 100], e: [0, 1, 0, 1, 2, 1] });
    expect(walkSlots(walkOnly.walk, 8).map(({ x, at }) => [x, at])).toEqual([
      [0, 0],
      [8, 8],
      [16, 16],
    ]);
  });

  it("are found in the ring and the nearest of a few random picks wins", () => {
    const grid = createSlotGrid(laneSlots(graph, 15));
    const found = slotsInRing(grid, 0, 0, CAR_RING);
    expect(found.length).toBeGreaterThan(50);
    for (const { x, z } of found) {
      expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(CAR_RING.min);
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(CAR_RING.max);
    }
    const picks = [5, 1, 9];
    const chosen = chooseSlot(found, 0, 0, () => picks.shift() ?? 0);
    const nearest = [5, 1, 9]
      .map((i) => found[i])
      .sort((a, b) => Math.hypot(a?.x ?? 0, a?.z ?? 0) - Math.hypot(b?.x ?? 0, b?.z ?? 0))[0];
    expect(chosen).toBe(nearest);
    expect(chooseSlot<Slot>([], 0, 0, () => 0)).toBeUndefined();
  });
});

describe("NPC simulation", () => {
  it("asks once for each place where a new car may start, not for each try (REQ-073)", () => {
    const npc = createNpcSimulation(graph, { seed: 4 });
    npc.step(1 / 60, alone(view()));
    const slots = new Set(laneSlots(graph, 15).map(({ x, z }) => `${x} ${z}`));
    const asked = new Map<string, number>();
    const canSee = (x: number, z: number) => {
      const place = `${x} ${z}`;
      if (slots.has(place)) asked.set(place, (asked.get(place) ?? 0) + 1);
      return false;
    };
    // Far from the first place some of the cars are gone, so new ones start.
    npc.step(1, alone(view(230, 0, { canSee })));
    expect(asked.size).toBeGreaterThan(50);
    expect(Math.max(...asked.values())).toBe(1);
  });

  it("fills the ring around the player at once (cars may have moved for one step)", () => {
    const npc = createNpcSimulation(graph, { seed: 4 });
    npc.step(1 / 60, alone(view()));
    expect(npc.cars).toHaveLength(CAR_RING.target);
    expect(npc.pedestrians).toHaveLength(PEDESTRIAN_RING.target);
    const far = npc.cars.map((car) => {
      const { x, z } = carPose(graph, car);
      expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(CAR_RING.min - 1);
      expect(Math.hypot(x, z)).toBeLessThanOrEqual((isMain(car) ? ALONG.max : CAR_RING.max) + 1);
      return Math.hypot(x, z) > CAR_RING.max + 1;
    });
    // The player stands on a main street: some of its cars are far away (A-341).
    expect(far).toContain(true);
    for (const person of npc.pedestrians) {
      const { x, z } = pedestrianPose(graph.walk, person);
      expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(PEDESTRIAN_RING.min - 1);
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(PEDESTRIAN_RING.max + 1);
    }
  });

  it("drops what is left behind and refills the ring where the player went", () => {
    const npc = createNpcSimulation(graph, { seed: 4 });
    npc.step(1 / 60, alone(view()));
    for (let i = 0; i < 600; i++) npc.step(1 / 60, alone(view(500, 500)));
    for (const car of npc.cars) {
      const { x, z } = carPose(graph, car);
      const most = isMain(car) ? ALONG.despawn : CAR_RING.despawn;
      expect(Math.hypot(x - 500, z - 500)).toBeLessThanOrEqual(most);
    }
    expect(npc.cars.length).toBeGreaterThanOrEqual(6);
    expect(npc.pedestrians.length).toBeGreaterThanOrEqual(10);
  });

  it("keeps the REQ-026 ring: new ones appear 60 to 180 m away, removal beyond 200 m", () => {
    for (const ring of [CAR_RING, PEDESTRIAN_RING]) {
      expect(ring.min).toBe(60);
      expect(ring.max).toBe(180);
      expect(ring.despawn).toBe(200);
    }
    // Along a main street they come from beyond the distance up to which cars are drawn, 350 m.
    expect(CAR_RING.along).toEqual({ max: 390, despawn: 420 });
  });

  it("tops up the ring only out of the camera's view", () => {
    const npc = createNpcSimulation(graph, { seed: 3 });
    npc.step(0.1, alone(view()));
    const known = new Set([...npc.cars, ...npc.pedestrians].map(({ id }) => id));
    const seen: number[] = [];
    // The camera sees everything east of x = 0.
    const watching = view(0, 0, { canSee: (x: number) => x > 0 });
    for (let k = 0; k < 600; k++) {
      // Make room: some of the first cars are removed so new ones must come.
      if (k % 60 === 0) {
        const first = npc.cars.find(({ id }) => known.has(id));
        if (first) npc.removeCar(first.id);
      }
      npc.step(0.1, alone(watching));
      for (const car of npc.cars) {
        if (known.has(car.id)) continue;
        known.add(car.id);
        seen.push(carPose(graph, car).x);
      }
      for (const person of npc.pedestrians) {
        if (known.has(person.id)) continue;
        known.add(person.id);
        seen.push(pedestrianPose(graph.walk, person).x);
      }
    }
    expect(seen.length).toBeGreaterThan(3);
    // One step of driving at most (14 m/s for 0.1 s) past the edge of the view.
    expect(Math.max(...seen)).toBeLessThan(2);
  });

  it("removes what is out of view beyond 200 m but keeps what the camera still sees", () => {
    const npc = createNpcSimulation(graph, { seed: 4, carRing: NEAR_CARS });
    npc.step(0.1, alone(view()));
    const ids = npc.cars.map(({ id }) => id);
    // The player jumps 230 m; the camera still sees the west half of the old ring.
    npc.step(SPAWN_TICK, alone(view(230, 0, { canSee: (x: number) => x < 0 })));
    for (const car of npc.cars) {
      if (!ids.includes(car.id)) continue;
      const { x, z } = carPose(graph, car);
      const distance = Math.hypot(x - 230, z);
      // Up to 200 m at the check; then it drives on for the rest of the step.
      expect(distance <= 200 + 14 * SPAWN_TICK || x < 0).toBe(true);
    }
    expect(npc.cars.some((car) => ids.includes(car.id) && carPose(graph, car).x < 0)).toBe(true);
  });

  it("spawns nobody where the ring holds no slots", () => {
    const simulation = createNpcSimulation(graph, { seed: 3 });
    simulation.step(1, alone(view(50_000, 50_000)));
    expect([simulation.cars.length, simulation.pedestrians.length]).toEqual([0, 0]);
  });

  it("tells how far its random numbers are, those of the cars apart from those of the people", () => {
    const npc = createNpcSimulation(graph, { seed: 4 });
    expect(npc.random).toEqual({ cars: 4, people: mixSeed(4, 26) });
    npc.step(1 / 60, alone(view()));
    const { cars, people } = npc.random;
    expect(cars).not.toBe(4);
    expect(people).not.toBe(mixSeed(4, 26));
  });

  it("is deterministic for a seed", () => {
    const states = [4, 4, 5].map((seed) => {
      const npc = createNpcSimulation(graph, { seed });
      for (let i = 0; i < 300; i++) npc.step(1 / 60, alone(view(i, 0)));
      return JSON.stringify([npc.cars, npc.pedestrians]);
    });
    expect(states[0]).toBe(states[1]);
    expect(states[0]).not.toBe(states[2]);
  });

  it("does not spawn people inside buildings", () => {
    const npc = createNpcSimulation(graph, { seed: 4, insideFootprint: (x) => x > 0 });
    npc.step(1 / 60, alone(view()));
    expect(npc.pedestrians.length).toBeGreaterThan(0);
    for (const person of npc.pedestrians) {
      expect(pedestrianPose(graph.walk, person).x).toBeLessThanOrEqual(0);
    }
  });

  it("makes NPC cars an obstacle for the player's car and reports a crash", () => {
    const npc = createNpcSimulation(graph, { seed: 4 });
    npc.step(1 / 60, alone(view()));
    const [target] = npc.cars;
    if (!target) throw new Error("no car");
    const pose = carPose(graph, target);
    // Head-on: the player's car stands 3.5 m in front of the NPC car and drives at it.
    const x = pose.x + 3.5 * Math.sin(pose.heading);
    const z = pose.z + 3.5 * Math.cos(pose.heading);
    const player = { x, z, heading: pose.heading + Math.PI, speed: 8, steerAngle: 0 };
    const { car, impact, hit, point, normal } = npc.collideCar(player);
    expect(Math.hypot(car.x - pose.x, car.z - pose.z)).toBeGreaterThan(3.5);
    expect(impact).toBeGreaterThan(8);
    expect(hit).toBe(target);
    expect(target.stalled).toBe(3);
    // The impact point is on the front of the NPC car, the normal points to the player.
    const half = carHalfLength(target);
    expect(point[0]).toBeCloseTo(pose.x + half * Math.sin(pose.heading), 9);
    expect(point[1]).toBeCloseTo(pose.z + half * Math.cos(pose.heading), 9);
    expect(normal[0]).toBeCloseTo(Math.sin(pose.heading), 9);
    expect(normal[1]).toBeCloseTo(Math.cos(pose.heading), 9);
    // A wreck (stalled for good) stays stalled when it is hit again.
    target.stalled = Infinity;
    npc.collideCar(player);
    expect(target.stalled).toBe(Infinity);
    const miss = npc.collideCar({ ...player, x: 9999 });
    expect([miss.hit, miss.impact, miss.point, miss.normal]).toEqual([
      undefined,
      0,
      [9999, player.z],
      [0, 0],
    ]);
    const box = npc.carBoxes()[0];
    expect(box).toMatchObject({ x: pose.x, z: pose.z, heading: pose.heading });
  });

  it("keeps the walker out of NPC cars", () => {
    const npc = createNpcSimulation(graph, { seed: 4 });
    npc.step(1 / 60, alone(view()));
    const [target] = npc.cars;
    if (!target) throw new Error("no car");
    const pose = carPose(graph, target);
    const moved = outOfBodies(pose, 0.3, npc.carBoxes());
    expect(Math.hypot(moved.x - pose.x, moved.z - pose.z)).toBeGreaterThan(0.9);
  });

  it("lets cars brake for the walker and the player's car", () => {
    const npc = createNpcSimulation(graph, { seed: 4 });
    npc.step(1 / 60, alone(view()));
    const [target] = npc.cars;
    if (!target) throw new Error("no car");
    // Stand 12 m ahead of the first car, on its lane, for 10 s.
    const ahead = carPose(graph, { ...target, s: target.s + 12 });
    for (let i = 0; i < 600; i++) {
      npc.step(1 / 60, alone(view(ahead.x, ahead.z, { walker: { x: ahead.x, z: ahead.z } })));
    }
    const after = carPose(graph, target);
    expect(Math.hypot(after.x - ahead.x, after.z - ahead.z)).toBeGreaterThan(2);
    const car = { x: ahead.x, z: ahead.z, heading: 0, speed: 0 };
    for (let i = 0; i < 60; i++) npc.step(1 / 60, alone(view(ahead.x, ahead.z, { car })));
    expect(target.speed).toBeLessThan(0.1);
  });

  it("splits a long frame into short steps", () => {
    const npc = createNpcSimulation(graph, { seed: 4 });
    npc.step(1 / 60, alone(view()));
    const [target] = npc.cars;
    const s = target?.s ?? 0;
    npc.step(0.5, alone(view()));
    expect(target?.s).toBeGreaterThan(s);
  });

  it("removes a car by its id", () => {
    const npc = createNpcSimulation(graph, { seed: 4 });
    npc.step(1 / 60, alone(view()));
    const [first, second] = npc.cars;
    const count = npc.cars.length;
    npc.removeCar(first?.id ?? -1);
    expect(npc.cars).toHaveLength(count - 1);
    expect(npc.cars[0]).toBe(second);
    npc.removeCar(-5);
    expect(npc.cars).toHaveLength(count - 1);
  });
});

it("reports no shout text for an unrecognized line index", () => {
  const npc = createNpcSimulation(graph, { seed: 4 });
  npc.step(1 / 60, alone(view()));
  const person = npc.pedestrians[0];
  if (!person) throw new Error("Missing pedestrian");
  person.shouting = 1;
  person.line = 0;
  expect(npc.states().pedestrians[0]?.shout).toBe("Hey!");
  person.line = -1;
  expect(npc.states().pedestrians[0]?.shout).toBeNull();
});

it("rejects a stale sidewalk spawn if its origin lies inside a building", () => {
  const data = graphOf([], { xz: [800, 0, 960, 0], e: [0, 1, 0] });
  const edges = [...data.walk.edges];
  const positions: { x: number; z: number }[] = [];
  const npc = createNpcSimulation(
    { ...data, walk: { ...data.walk, edges } },
    {
      pedestrianRing: { ...PEDESTRIAN_RING, target: 1 },
      insideFootprint: (x, z) => {
        positions.push({ x, z });
        return x === 80 && z === 0;
      },
    },
  );
  edges.length = 0;
  npc.step(0, alone(view()));
  expect(positions).toEqual(Array.from({ length: 4 }, () => ({ x: 80, z: 0 })));
  expect(npc.states().pedestrians).toEqual([]);
});

it("throws when the cached traffic spawn refers to a removed lane", () => {
  const data = graphOf([
    lane(
      [
        [80, 0],
        [100, 0],
      ],
      36,
      [],
      { to: 0 },
    ),
  ]);
  const lanes = [...data.lanes];
  const npc = createNpcSimulation({ ...data, lanes });
  lanes.length = 0;
  expect(() => npc.step(0, alone(view()))).toThrow(TypeError);
  expect(npc.cars).toEqual([]);
});
