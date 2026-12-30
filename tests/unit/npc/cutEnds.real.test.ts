// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026 on the shipped map: where the edge of the map cuts a street, the cars turn round. None
// vanishes in front of the player, and none has to wait long for its turn.
import { describe, expect, it } from "vitest";
import { boxGap } from "../../../src/cars/collision";
import { joinCutEnds } from "../../../src/npc/cutEnds";
import { lanePose, type Lane } from "../../../src/npc/graph";
import { LEVELS } from "../../../src/npc/levels";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { CAR_RING, PEDESTRIAN_RING } from "../../../src/npc/spawn";
import { carPose } from "../../../src/npc/traffic";
import { loadRealWorld } from "../realWorld";
import { alone } from "./alone";
import { lightsOf } from "./realLights";

const DT = 1 / 30;
const world = loadRealWorld();
const { graph: streets, surfaceAt, groundAt, isFree } = world;
const graph = joinCutEnds(streets);
const { lanes } = graph;
const [START, , MOST] = LEVELS.high;
/** The turns come after the lanes of the map. */
const inFile = streets.lanes.length;
const turns = lanes.slice(inFile);

/** The places of a lane, one for each half metre. */
const along = (lane: Lane) =>
  Array.from({ length: Math.ceil(lane.length * 2) + 1 }, (_, i) => lanePose(lane, i / 2));

it("five of the six ends have a way back; the last one is a lane without another side", () => {
  const ends = lanes.flatMap(({ next }, index) => (next.length === 0 ? [index] : []));
  expect(turns).toHaveLength(5);
  expect(ends).toEqual([1248]);
  expect(streets.lanes.filter(({ next }) => next.length === 0)).toHaveLength(6);
  // No car drives into the last one.
  const into = lanes.flatMap(({ next }, index) => (next.includes(1248) ? [index] : []));
  expect(lanes.filter(({ next }) => next.some((turn) => into.includes(turn)))).toEqual([]);
});

/** The way of a car that turns round: the turn, and the lane behind it as far as the turn may reach. */
const wayOf = (turn: Lane) => {
  const behind = lanes[turn.next[0] as number] as Lane;
  return [...along(turn), ...along(behind).slice(1, 29)];
};

it("the turns are free of trees, posts and walls, and climb no more than a kerb", () => {
  for (const turn of turns) {
    const places = wayOf(turn);
    expect(places.filter(({ x, z, heading }) => !isFree(x, z, heading, 4.9, 1.9))).toEqual([]);
    const heights = places.map(({ x, z }) => groundAt(x, z));
    const steps = heights.slice(1).map((height, i) => Math.abs(height - (heights[i] as number)));
    expect(Math.max(...steps)).toBeLessThan(0.2);
  }
});

it("four turns leave the carriageway only for the verge between the two sides", () => {
  const verge = turns.map((turn) => {
    const off = wayOf(turn).filter(({ x, z }) => surfaceAt(x, z) !== "carriageway");
    return [turn.from, off.length / 2] as const;
  });
  // The street at (-2809, -1200) ends 3.6 m behind its last junction, so its turn starts at the edge.
  const [atEdge, others] = [1665, new Map(verge)];
  expect(others.get(atEdge)).toBeLessThan(14);
  others.delete(atEdge);
  expect(others.size).toBe(4);
  expect(Math.max(...others.values())).toBeLessThan(5);
});

it("where a one-way street comes towards the end, no car turns through one that waits", () => {
  const place = { x: -2088, z: -1500 };
  const npc = createNpcSimulation(graph, {
    seed: 4,
    carRing: { ...CAR_RING, target: START.cars },
    pedestrianRing: { ...PEDESTRIAN_RING, target: 0 },
  });
  const turned = new Set<number>();
  let deepest = 0;
  for (let i = 0; i < 240 / DT; i++) {
    npc.step(DT, alone(place));
    const boxes = npc.carBoxes();
    for (const [k, { id, lane }] of npc.cars.entries()) {
      if (lanes[lane]?.from !== 1696) continue;
      turned.add(id);
      const own = boxes[k] as (typeof boxes)[number];
      for (const other of boxes)
        if (other !== own && Math.hypot(other.x - own.x, other.z - own.z) < 6)
          deepest = Math.max(deepest, -boxGap(own, other));
    }
  }
  expect(turned.size).toBeGreaterThan(5);
  expect(deepest).toBeLessThan(0.1);
}, 60_000);

it("whoever turned round stops at the light behind the turn, at (-2809, -1200) too", () => {
  let now = 0;
  const { lights, walkLight } = lightsOf(world, () => now);
  const lightOf = (lane: Lane) =>
    lights(graph.nodeIds[lane.node] ?? -1, lanePose(lane, lane.length).heading);
  const behind = turns.map(({ next }) => next[0] as number);
  // Of the lanes behind the turns only this one ends at a light.
  const lit = behind.filter((lane) => lightOf(lanes[lane] as Lane) !== "off");
  expect(lit).toEqual([1671]);
  const npc = createNpcSimulation(graph, {
    seed: 1,
    trafficLightState: lights,
    walkLight,
    carRing: { ...CAR_RING, target: START.cars },
    pedestrianRing: { ...PEDESTRIAN_RING, target: 0 },
  });
  const before = new Map<number, number>();
  const stood = new Map<number, number>();
  let [atRed, behindTurn, longest] = [0, 0, 0];
  // Five rounds of the light.
  for (let i = 0; i < 210 / DT; i++) {
    now = i * DT;
    npc.step(DT, alone({ x: -2752, z: -1172 }));
    const boxes = npc.carBoxes();
    for (const [k, { id, lane, speed }] of npc.cars.entries()) {
      const { x, z } = boxes[k] as (typeof boxes)[number];
      const last = before.get(id) ?? lane;
      const left = lanes[last] as Lane;
      // Each line with a light near the end counts, also the one on the way to the turn.
      if (last !== lane && !left.junction && Math.hypot(x + 2809, z + 1200) < 80) {
        if (lightOf(left) === "red") atRed += 1;
        if (last === 1671) behindTurn += 1;
      }
      before.set(id, lane);
      const waits = speed < 0.1 && (lane === 1671 || lane >= inFile);
      stood.set(id, waits ? (stood.get(id) ?? 0) + DT : 0);
      longest = Math.max(longest, stood.get(id) ?? 0);
    }
  }
  expect(atRed).toBe(0);
  // Two cars wait behind the turn. With room for one only 9 cars pass, and one stands for 17 s.
  expect(behindTurn).toBeGreaterThan(12);
  expect(longest).toBeGreaterThan(5);
  expect(longest).toBeLessThan(16);
}, 60_000);

describe("a player who looks at an end for two minutes", () => {
  it.each([
    ["(-1050, -705)", { x: -1105, z: -720 }, { x: -1050, z: -705 }],
    ["(999, 32)", { x: 940, z: 18 }, { x: 999, z: 32 }],
  ])("sees no car vanish at %s, and no queue there", (_, place, end) => {
    const heading = Math.atan2(end.x - place.x, end.z - place.z);
    const canSee = (x: number, z: number) => {
      const [dx, dz] = [x - place.x, z - place.z];
      const away = Math.hypot(dx, dz);
      return away < 350 && dx * Math.sin(heading) + dz * Math.cos(heading) > away * 0.7;
    };
    const npc = createNpcSimulation(graph, {
      seed: 1,
      carRing: { ...CAR_RING, target: START.cars },
      pedestrianRing: { ...PEDESTRIAN_RING, target: 0 },
    });
    npc.want({ cars: MOST?.cars ?? 0, people: 0 }, true);
    const stood = new Map<number, number>();
    const turned = new Set<number>();
    let [vanished, longest] = [0, 0];
    let before = new Map<number, { x: number; z: number }>();
    for (let i = 0; i < 120 / DT; i++) {
      npc.step(DT, alone({ ...place, canSee, canSeeCar: canSee }));
      const here = new Map(npc.cars.map((car) => [car.id, carPose(graph, car)]));
      for (const [id, { x, z }] of before) if (!here.has(id) && canSee(x, z)) vanished += 1;
      for (const { id, lane, speed } of npc.cars) {
        if (lane >= inFile) turned.add(id);
        const { x, z } = here.get(id) as { x: number; z: number };
        const stands = speed < 0.1 && Math.hypot(x - end.x, z - end.z) < 160;
        stood.set(id, stands ? (stood.get(id) ?? 0) + DT : 0);
        longest = Math.max(longest, stood.get(id) ?? 0);
      }
      before = here;
    }
    expect(vanished).toBe(0);
    expect(turned.size).toBeGreaterThan(5);
    expect(longest).toBeLessThan(20);
  });
});
