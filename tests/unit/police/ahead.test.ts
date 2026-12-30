// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073, REQ-061: what the police cars measure in a step. These tests count the work and not the time.
import { beforeEach, expect, it, vi } from "vitest";
import { lanePose, nearestOnLane, parseRoadGraph, type Lane } from "../../../src/npc/graph";
import { laneSlots } from "../../../src/npc/spawn";
import { createLookAhead, pushesInto } from "../../../src/police/ahead";
import { createPoliceDriver, createPoliceOffice } from "../../../src/police/drive";
import { createRoads, type Leg } from "../../../src/police/route";
import { POLICE } from "../../../src/police/rules";
import {
  gapToBody,
  HALF_LENGTH,
  HALF_WIDTH,
  peopleBoxes,
  type Solid,
} from "../../../src/police/space";
import { bodyOf } from "../../../src/police/squad";
import { createRng } from "../../../src/rng";
import { worldJson } from "../worldFile";
import { car, distance, driver, last, open, run, street, there, view } from "./street";

const seen = vi.hoisted(() => ({ gaps: 0, places: [] as string[] }));

vi.mock("../../../src/police/space", async (original) => {
  const real = await original<typeof import("../../../src/police/space")>();
  const gapToBody: typeof real.gapToBody = (...args) => {
    seen.gaps += 1;
    return real.gapToBody(...args);
  };
  return { ...real, gapToBody };
});

vi.mock("../../../src/npc/graph", async (original) => {
  const real = await original<typeof import("../../../src/npc/graph")>();
  const nearestOnLane = (lane: Lane, x: number, z: number) => {
    seen.places.push(`${lane.xs[0]} ${x} ${z}`);
    return real.nearestOnLane(lane, x, z);
  };
  return { ...real, nearestOnLane };
});

beforeEach(() => {
  seen.gaps = 0;
  seen.places = [];
});

it("measures the exact gap only to people close by", () => {
  const far = peopleBoxes(Array.from({ length: 60 }, (_, i) => ({ x: 20 + i, z: i })));
  const police = driver();
  expect(there(run(police, 5, view({ people: far })))).not.toHaveLength(0);
  expect(seen.gaps).toBe(0);
  // Someone 3 m beside the car is close enough to be measured, but it does not touch them.
  const { x, z } = last(run(police, 1 / 60, view()));
  police.step("chasing", view({ people: [...far, ...peopleBoxes([{ x: x + 3, z }])] }));
  expect(seen.gaps).toBe(1);
});

it("finds the place of a traffic car on a lane once for all police cars and all looks", () => {
  const graph = street();
  const office = createPoliceOffice(graph);
  const world = {
    graph,
    grid: () => open,
    heightAt: () => 0,
    contains: () => true,
    pick: () => 0,
  };
  const two = [0, 1].map(() => createPoliceDriver(world, office, POLICE.maxSpeed));
  // Both begin 100 m behind the player, 20 m apart, with a car that stands ahead of them.
  two.forEach((police, i) => {
    const at = { ref: 0, at: 500 - 20 * i, x: -1.5, z: -100 - 20 * i };
    const pose = { x: at.x, y: 0, z: at.z, heading: 0, speed: 10 };
    police.begin({ pose, at, shift: 0 });
  });
  const boxes = [car(-1.5, -75.25)];
  const partners = [car(-1.5, -100), car(-1.5, -120)].map((box) => bodyOf({ ...box, y: 0 }));
  two.forEach((police, i) => {
    police.step("chasing", view({ boxes, partners: partners.slice(1 - i, 2 - i) }));
  });
  expect(seen.places.filter((place) => place === "-1.5 -1.5 -75.25")).toHaveLength(1);
});

it("looks for the place of a car only within the reach of the way, to the rounding", () => {
  const boxAhead = createLookAhead(street());
  const legs = [{ lane: 0, start: -600 }];
  // The car is at z = 0 and looks 45 m ahead; the box adds twice its half length and width.
  const most = 45 + HALF_WIDTH + POLICE.sideGap + 2 + 2 * (2 + 0.9);
  const asked = (z: number) => {
    seen.places = [];
    expect(boxAhead(legs, [car(-1.5, z)], 0, 0, 45)).toBeUndefined();
    return seen.places.length;
  };
  expect(asked(most * (1 - 2e-10))).toBe(1);
  expect(asked(most * (1 + 2e-10))).toBe(0);
  expect(asked(most * 1.01)).toBe(0);
});

/** The same questions with the exact measure for everybody, as they were asked before REQ-073. */
const pushedBefore = (bodies: readonly Solid[], at: Solid, before: Solid) =>
  bodies.some((body) => gapToBody(body, at) < Math.min(0, gapToBody(body, before)));

function aheadBefore(
  lanes: readonly Lane[],
  legs: readonly Leg[],
  boxes: readonly Solid[],
  shift: number,
  from: number,
  to: number,
) {
  let found: { box: Solid; gap: number; speed: number } | undefined;
  const own = legs[0] as Leg;
  const here = lanePose(lanes[own.lane] as Lane, -own.start);
  const reach = Math.max(-from, to) + Math.abs(shift) + HALF_WIDTH + POLICE.sideGap + 2;
  for (const box of boxes) {
    if (distance(box, here) > reach + 2 * (box.halfLength + box.halfWidth)) continue;
    for (const { lane, start } of legs) {
      const hit = nearestOnLane(lanes[lane] as Lane, box.x, box.z);
      const at = start + hit.s;
      const pose = lanePose(lanes[lane] as Lane, hit.s);
      const turn = box.heading - pose.heading;
      const sin = Math.abs(Math.sin(turn));
      const cos = Math.abs(Math.cos(turn));
      const long = box.halfLength * cos + box.halfWidth * sin;
      const wide = box.halfLength * sin + box.halfWidth * cos;
      if (distance(box, pose) > Math.abs(hit.offset) + long) continue;
      if (Math.abs(-hit.offset - shift) >= wide + HALF_WIDTH + POLICE.sideGap) continue;
      if (at < from || at > to) continue;
      const gap = at - long - HALF_LENGTH;
      if (!found || gap < found.gap) found = { box, gap, speed: box.speed * Math.cos(turn) };
    }
  }
  return found;
}

it("gives the same answers about pushing as the exact measure, at 20,000 random places", () => {
  const random = createRng(42);
  const within = (size: number) => (random.next() - 0.5) * size;
  const answers = { yes: 0, no: 0 };
  for (let i = 0; i < 20_000; i++) {
    // Far away, close by, and just touching.
    const size = [200, 14, 7][i % 3] as number;
    const before = car(within(500), within(500), { heading: within(7) });
    const now = {
      ...before,
      x: before.x + within(0.8),
      z: before.z + within(0.8),
      heading: before.heading + within(0.1),
    };
    const at = () => ({ x: now.x + within(size), z: now.z + within(size) });
    const box = { ...before, ...at(), heading: within(7), halfLength: 0.5 + random.next() * 5 };
    const bodies: Solid[] = [...peopleBoxes([at()]), box];
    const pushes = pushesInto(bodies, now, before);
    expect(pushes).toBe(pushedBefore(bodies, now, before));
    answers[pushes ? "yes" : "no"] += 1;
  }
  expect(answers.yes).toBeGreaterThan(1000);
  expect(answers.no).toBeGreaterThan(1000);
});

it("finds the same car ahead as before, to the last bit, on 1,500 random ways of the map", () => {
  const random = createRng(7);
  const within = (size: number) => (random.next() - 0.5) * size;
  const graph = parseRoadGraph(worldJson("roadgraph.json"));
  const roads = createRoads(graph);
  const slots = laneSlots(graph);
  const slot = () => slots[random.int(slots.length)] as (typeof slots)[number];
  const boxAhead = createLookAhead(graph);
  const answers = { some: 0, none: 0 };
  for (let i = 0; i < 100; i++) {
    const goal = slot();
    const field = roads.wayTo(new Map([[goal.ref, goal.at]]));
    const start = slot();
    const near = roads.ring(start.x, start.z, 0, 70);
    // On the lanes and beside them, and a few far away. The same bodies for all cars and looks.
    const boxes = Array.from({ length: 40 }, (_, k): Solid => {
      const { x, z, ref, at } = k < 36 ? (near[random.int(near.length)] as typeof start) : slot();
      const { heading } = lanePose(graph.lanes[ref] as Lane, at);
      const place = { x: x + within(8), z: z + within(8) };
      if (k % 4 === 0) return peopleBoxes([place])[0] as Solid;
      return car(place.x, place.z, { heading: heading + within(1), speed: within(30) });
    });
    for (let look = 0; look < 15; look++) {
      // Some bodies are somewhere else in the next step, and some have another shape.
      if (look % 5 === 4) {
        for (const box of boxes.slice(0, 10)) {
          Object.assign(box, { x: box.x + within(2), heading: within(7), halfLength: 1.5 });
        }
        for (const box of boxes.slice(10, 20)) Object.assign(box, { z: box.z + within(2) });
      }
      const from = near[random.int(near.length)] as typeof start;
      const spot = { lane: from.ref, s: from.at + random.next() * 10 };
      const legs = roads.legs(field, spot, POLICE.wayAhead);
      const shift = look % 3 === 0 ? 0 : within(10);
      const [least, most] = look % 2 === 0 ? [0, 45] : [-4.1, 30];
      const found = boxAhead(legs, boxes, shift, least, most);
      const known = aheadBefore(graph.lanes, legs, boxes, shift, least, most);
      expect(found?.box).toBe(known?.box);
      expect(found?.gap).toBe(known?.gap);
      expect(found?.speed).toBe(known?.speed);
      answers[found ? "some" : "none"] += 1;
    }
  }
  // Both answers come often enough to count.
  expect(answers.some).toBeGreaterThan(200);
  expect(answers.none).toBeGreaterThan(200);
});
