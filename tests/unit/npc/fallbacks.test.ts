// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { lanePose, nearestOnLane, type Lane, type WalkGraph } from "../../../src/npc/graph";
import { createPedestrian, pedestrianPose, stepPedestrians } from "../../../src/npc/pedestrians";
import { laneSlots, walkSlots } from "../../../src/npc/spawn";
import { applyDent } from "../../../src/cars/wreck";
import { graphOf, lane } from "./fixtures";

const coordinates = (...values: number[]) => Float64Array.from(values);

const shortLane: Lane = {
  xs: coordinates(),
  zs: coordinates(),
  along: coordinates(),
  length: 0,
  speed: 10,
  next: [],
  node: 0,
  junction: false,
  yieldTo: [],
  from: -1,
};

it("defaults missing road and sidewalk coordinate components to zero", () => {
  const packed = Array<number>(4);
  packed[2] = 30;
  packed[3] = 40;
  const graph = graphOf([{ ...lane([], 36, [], { to: 0 }), p: packed }], {
    xz: packed,
    e: [0, 1, 0],
  });
  const first = graph.lanes[0];
  if (!first) throw new Error("Missing lane");
  expect([...first.xs]).toEqual([0, 3]);
  expect([...first.zs]).toEqual([0, 4]);
  expect([...first.along]).toEqual([0, 5]);
  expect([...graph.walk.xs]).toEqual([0, 3]);
  expect([...graph.walk.zs]).toEqual([0, 4]);
  expect(graph.walk.edges).toEqual([{ a: 0, b: 1, crossing: false, length: 5 }]);
  expect(graph.walk.links).toEqual([[0], [0]]);
});

it.each([0, 1])("rejects a walking edge missing endpoint %i", (missing) => {
  const edge = Array<number>(3);
  edge[1 - missing] = 0;
  edge[2] = 0;
  expect(() => graphOf([], { xz: [0, 0], e: edge })).toThrow("Road graph: bad walk");
});

it("uses the origin for an empty lane and zero progress on a segment without distance samples", () => {
  expect(lanePose(shortLane, 10)).toEqual({ x: 0, z: 0, heading: 0 });
  const laneWithoutDistances = { ...shortLane, xs: coordinates(2, 4, 6), length: 4 };
  expect(lanePose(laneWithoutDistances, 1)).toEqual({ x: 4, z: 0, heading: Math.PI / 2 });
  expect(nearestOnLane(laneWithoutDistances, 5, 3)).toEqual({ s: 1, offset: 3 });
  expect(laneSlots({ ...graphOf([]), lanes: [laneWithoutDistances] }, 1)).toEqual([
    { x: 2, z: 0, at: 0, ref: 0 },
    { x: 4, z: 0, at: 1, ref: 0 },
    { x: 4, z: 0, at: 2, ref: 0 },
    { x: 4, z: 0, at: 3, ref: 0 },
  ]);
});

it("interpolates from zero when only the segment end distance is available", () => {
  const laneWithOneDistance = {
    ...shortLane,
    xs: coordinates(2, 4, 6),
    zs: coordinates(1),
    along: coordinates(0, 2),
    length: 4,
  };
  expect(lanePose(laneWithOneDistance, 1)).toEqual({
    x: 3,
    z: 0.5,
    heading: Math.atan2(2, -1),
  });

  // Starting at the second point, there is no end sample. A decreasing distance holds at the start.
  expect(lanePose(laneWithOneDistance, 3)).toEqual({ x: 4, z: 0, heading: Math.PI / 2 });

  // A single distance sample means the same early/stationary behavior is used by spawn slots.
  const onlyDistance = { ...shortLane, length: 1, along: coordinates(-1) };
  expect(lanePose(onlyDistance, -0.5)).toEqual({ x: 0, z: 0, heading: 0 });
  expect(laneSlots({ ...graphOf([]), lanes: [onlyDistance] })).toEqual([
    { x: 0, z: 0, at: 0, ref: 0 },
  ]);
});

it("projects onto a lane with no northing samples", () => {
  const missingNorthing = { ...shortLane, xs: coordinates(2, 4), along: coordinates(0, 2) };
  expect(nearestOnLane(missingNorthing, 5, -2)).toEqual({ s: 2, offset: -2 });
});

it("samples sidewalk slots and pedestrian poses with an absent coordinate axis", () => {
  const edge = { a: 0, b: 1, crossing: false, length: 4 };
  const path: WalkGraph = {
    xs: coordinates(),
    zs: coordinates(1, 5),
    edges: [edge],
    links: [[0], [0]],
  };
  expect(walkSlots(path, 2)).toEqual([
    { x: 0, z: 1, ref: 0, at: 0 },
    { x: 0, z: 3, ref: 0, at: 2 },
  ]);
  const person = createPedestrian(1, 0, 2, true, 1, 0.5, 0);
  expect(pedestrianPose(path, person)).toEqual({ x: -0.5, z: 3, heading: 0 });

  const east = { ...path, xs: coordinates(1, 5), zs: coordinates() };
  expect(walkSlots(east, 2)).toEqual([
    { x: 1, z: 0, ref: 0, at: 0 },
    { x: 3, z: 0, ref: 0, at: 2 },
  ]);
  expect(pedestrianPose(east, person)).toEqual({ x: 3, z: 0.5, heading: 0 });
  expect(pedestrianPose({ ...path, edges: [] }, person)).toEqual({ x: 0, z: 1, heading: 0 });
});

it("turns back at a path end when the adjacency list for that vertex is absent", () => {
  const walk: WalkGraph = {
    xs: coordinates(0, 4),
    zs: coordinates(0, 0),
    edges: [{ a: 0, b: 1, crossing: false, length: 4 }],
    links: [[0]],
  };
  const person = createPedestrian(1, 0, 3, true, 2, 0, 0);
  stepPedestrians(walk, [person], 1, {
    cars: [],
    boxes: [],
    pushers: [],
    insideFootprint: () => false,
    random: () => 0,
  });
  expect([person.edge, person.t, person.forward]).toEqual([0, 1, false]);
  expect(pedestrianPose(walk, person)).toEqual({ x: 3, z: 0, heading: -Math.PI / 2 });
});

it("dents a vertex with implicit zero coordinates without growing the offset buffer", () => {
  const rest = Array<number>(6);
  rest[3] = 3;
  const dent = { x: 0, y: 0, z: 0, dx: 0, dy: 0.6, dz: 0.8, depth: 0.25 };
  const partial = new Float32Array(2);
  applyDent(rest, partial, dent);
  expect([...partial]).toEqual([0, Math.fround(0.15)]);
  const empty = new Float32Array(0);
  applyDent(rest, empty, dent);
  expect(empty).toHaveLength(0);
  const full = new Float32Array([0, 0, 0, 0.125, 0, 0]);
  applyDent(rest, full, dent);
  expect([...full]).toEqual([0, Math.fround(0.15), Math.fround(0.2), 0.125, 0, 0]);
});

const noTraffic = {
  cars: [],
  boxes: [],
  pushers: [],
  insideFootprint: () => false,
  random: () => 0,
};

it("checks nearby traffic against the origin when a waiting pedestrian's edge disappears", () => {
  const walk = graphOf([]).walk;
  const person = createPedestrian(1, 0, 0, true, 1, 0, 0);
  person.waited = 1;
  stepPedestrians(walk, [person], 0.25, { ...noTraffic, cars: [{ x: 0, z: 0, speed: 2 }] });
  expect([person.edge, person.waited, person.t]).toEqual([0, 1.25, 0]);
  expect(pedestrianPose(walk, person)).toEqual({ x: 0, z: 0, heading: 0 });
});

it("resumes walking on a surviving path when an old edge or a linked edge is missing", () => {
  const edges = Array<WalkGraph["edges"][number]>(3);
  edges[0] = { a: 0, b: 1, crossing: false, length: 4 };
  const walk: WalkGraph = {
    xs: coordinates(0, 4),
    zs: coordinates(0, 0),
    edges,
    links: [[0], [1]],
  };
  const person = createPedestrian(1, 0, 3.5, true, 2, 0, 0);
  stepPedestrians(walk, [person], 0.5, noTraffic);
  expect([person.edge, person.t, person.forward]).toEqual([0, 0.5, true]);
  // They stay where they were at the end of the old edge and drift to the new one.
  expect(pedestrianPose(walk, person)).toEqual({ x: 4.5, z: 0, heading: Math.PI / 2 });

  person.edge = 2;
  person.t = 0;
  stepPedestrians(walk, [person], 0.5, noTraffic);
  expect([person.edge, person.t, person.forward]).toEqual([0, 1, true]);

  person.edge = 2;
  person.t = 0;
  stepPedestrians(walk, [person], 0.5, { ...noTraffic, insideFootprint: (x) => x > 0 });
  expect([person.edge, person.t, person.forward]).toEqual([2, 0, false]);
  expect(pedestrianPose(walk, person).heading).toBe(1.5 * Math.PI);
});

it("keeps the previous edge when an out-of-range route choice cannot select a path", () => {
  const { walk } = graphOf([], { xz: [0, 0, 40, 0, 80, 0], e: [0, 1, 0, 1, 2, 0] });
  const person = createPedestrian(1, 0, 3.5, true, 2, 0, 0);
  stepPedestrians(walk, [person], 0.5, { ...noTraffic, random: () => 1 });
  expect([person.edge, person.t, person.forward]).toEqual([0, 0.5, false]);
  expect(pedestrianPose(walk, person)).toEqual({ x: 3.5, z: 0, heading: -Math.PI / 2 });
});
