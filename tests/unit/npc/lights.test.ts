// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { describe, expect, it, test } from "vitest";
import { parseRoadGraph } from "../../../src/npc/graph";
import type { StreetLifeData } from "../../../src/street/furniture";
import {
  createJunctionLights,
  JUNCTION_REACH,
  nodeCentres,
  planSignals,
} from "../../../src/npc/lights";
import { lanePose } from "../../../src/npc/graph";
import { signalGroups } from "../../../src/street/approaches";
import { carAspect } from "../../../src/street/signals";
import { createPedestrian, stepPedestrians } from "../../../src/npc/pedestrians";
import { createCar, stepTraffic, type TrafficLightState } from "../../../src/npc/traffic";
import { graphOf, junction, lane } from "./fixtures";

// Nodes 100 and 200 are two halves of one junction 10 m apart; node 300 is 60 m away.
const graph = graphOf(
  [
    lane(
      [
        [-50, 0],
        [-5, 0],
      ],
      50,
      [],
      { to: 0 },
    ),
    lane(
      [
        [0, 50],
        [0, 5],
      ],
      50,
      [],
      { to: 0 },
    ),
    lane(
      [
        [60, 0],
        [15, 0],
      ],
      50,
      [],
      { to: 1 },
    ),
    lane(
      [
        [100, 0],
        [65, 0],
      ],
      50,
      [],
      { to: 2 },
    ),
    lane(
      [
        [0, 5],
        [0, -5],
      ],
      50,
      [],
      { j: 0 },
    ),
  ],
  undefined,
  { id: [100, 200, 300], xz: [0, 0, 100, 0, 600, 0] },
);
const base: TrafficLightState = (node) => (node === 300 ? "green" : "red");
const signals = [
  { x: -6, z: 4 },
  { x: 14, z: -4 },
  { x: 64, z: 4 },
];

test("REQ-041 a node sits at the mean end of the lanes that reach it", () => {
  expect(JUNCTION_REACH).toBe(30);
  expect(nodeCentres(graph)).toEqual(
    new Map([
      [100, { x: -2.5, z: 2.5 }],
      [200, { x: 15, z: 0 }],
      [300, { x: 65, z: 0 }],
    ]),
  );
});

test("REQ-041 a dark signal turns its whole junction into one without lights", () => {
  const junctions = createJunctionLights(graph, [100, 200, 300], signals, base);
  expect(junctions.junctionOfSignal).toEqual([0, 0, 1]);
  expect([100, 200, 300, 999].map((node) => junctions.lights(node, 0))).toEqual([
    "red",
    "red",
    "green",
    "red",
  ]);
  junctions.darken(1);
  expect([100, 200, 300].map((node) => junctions.lights(node, 0))).toEqual(["off", "off", "green"]);
  junctions.darken(2);
  expect(junctions.lights(300, 0)).toBe("off");
});

test("REQ-041 only nodes with lights join a junction, and a signal without one changes nothing", () => {
  const junctions = createJunctionLights(graph, [100, 300], [{ x: 14, z: -4 }], base);
  // Node 200 has no light of its own, so it stays out of the junction of node 100.
  expect(junctions.junctionOfSignal).toEqual([0]);
  junctions.darken(0);
  expect([100, 200, 300].map((node) => junctions.lights(node, 0))).toEqual(["off", "red", "green"]);
  const none = createJunctionLights(graph, [], [{ x: 0, z: 0 }], base);
  expect(none.junctionOfSignal).toEqual([-1]);
  none.darken(0);
  none.darken(5);
  expect(none.lights(100, 0)).toBe("red");
});

test("REQ-041 the shipped slice has 29 junctions with lights (all three circles), and each signal has one", () => {
  const world = new URL("../../../web/public/world/turnerschule/", import.meta.url);
  const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, world), "utf8"));
  const street = read("streetlife.json") as StreetLifeData;
  const junctions = createJunctionLights(
    parseRoadGraph(read("roadgraph.json")),
    street.signalApproaches.map(([node]) => node),
    street.signals,
    base,
  );
  expect(new Set(junctions.junctionOfSignal).size).toBe(29);
  expect(junctions.junctionOfSignal).not.toContain(-1);
  expect(junctions.junctionOfSignal).toHaveLength(372);
});

describe("REQ-021 the plan of the lights on the shipped map", () => {
  const world = new URL("../../../web/public/world/turnerschule/", import.meta.url);
  const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, world), "utf8"));
  const street = read("streetlife.json") as StreetLifeData;
  const roads = parseRoadGraph(read("roadgraph.json"));
  const plan = planSignals(roads, street);
  const nodes = street.signalApproaches.map(([node]) => node);
  const { junctionOfSignal } = createJunctionLights(roads, nodes, street.signals, base);

  it("moves the lights of a crossing road that drove with the main road, and no others", () => {
    const moved = street.signals.flatMap(({ x, z, group }, i) =>
      plan.signals[i]?.group === group ? [] : [[Math.round(x), Math.round(z), group]],
    );
    expect(moved.sort()).toEqual([
      [-2300, 521, 0],
      [-2309, 521, 0],
      [-2825, -1174, 0],
      [162, -312, 0],
      [163, -300, 0],
    ]);
    const changed = plan.approaches.filter(
      ([, , group], i) => group !== street.signalApproaches[i]?.[2],
    );
    expect(changed).toHaveLength(5);
  });

  it("shows each lane the same as the head at its stop line, at every second of the cycle", () => {
    const groupOf = signalGroups(plan.approaches);
    const controlled = new Set(nodes);
    let compared = 0;
    for (const one of roads.lanes) {
      const node = roads.nodeIds[one.node] as number;
      const { x, z, heading } = lanePose(one, one.length);
      const group = groupOf(node, heading);
      if (one.junction || !controlled.has(node) || group === undefined) continue;
      // The head that faces the traffic of this lane, beside its end.
      const heads = street.signals.flatMap((signal, i) => {
        const gap = Math.hypot(signal.x - x, signal.z - z);
        const faces = Math.sin(heading + signal.heading) < -0.94;
        return signal.kind === "car" && faces && gap < 9 ? [{ gap, i }] : [];
      });
      const [head] = heads.sort((a, b) => a.gap - b.gap);
      if (!head) continue;
      const shown = plan.signals[head.i] as (typeof plan.signals)[number];
      for (let t = 0; t < 42; t++)
        expect(carAspect(t - shown.offset, shown.group)).toBe(
          carAspect(t - (plan.offsets.get(node) as number), group),
        );
      compared++;
    }
    // Two of the 185 approaches have no head of their own within 9 m.
    expect(compared).toBe(183);
  });

  it("keeps the lights of one junction together and gives the junctions times of their own", () => {
    const times = new Map<number, Set<number>>();
    plan.signals.forEach(({ offset }, i) => {
      const junction = junctionOfSignal[i] as number;
      times.set(junction, (times.get(junction) ?? new Set()).add(offset));
    });
    expect([...times.values()].map(({ size }) => size)).toEqual(Array(29).fill(1));
    const all = [...times.values()].map((one) => [...one][0]);
    expect(new Set(all).size).toBeGreaterThan(14);
    // The junction next to the start keeps the clock itself; the next one of the street is 13 s before it.
    const at = (x: number, z: number) =>
      plan.signals[street.signals.findIndex((one) => Math.hypot(one.x - x, one.z - z) < 1)]?.offset;
    expect([at(118.84, -269.24), at(3.64, -382.97)]).toEqual([0, 29]);
    // Two carriageways of one street, 35 m apart: two junctions, one time.
    expect(at(-2292, -980)).toBe(at(-2336, -951));
  });

  it("gives people the light of the crossing that they stand at, and none at a dark junction", () => {
    const lit = createJunctionLights(roads, nodes, street.signals, base, {
      ...{ crossings: plan.crossings, phases: plan.signals },
      light: (signal) => (signal % 2 === 0 ? "red" : "green"),
    });
    const [[edge, signal]] = [...plan.crossings] as [[number, number]];
    expect(plan.crossings.size).toBeGreaterThan(40);
    expect(lit.walkLight(edge)).toBe(signal % 2 === 0 ? "red" : "green");
    expect(lit.walkLight(-1)).toBe("off");
    lit.darken(signal);
    expect(lit.walkLight(edge)).toBe("off");
    expect(createJunctionLights(roads, nodes, street.signals, base).walkLight(edge)).toBe("off");
  });

  it("lets nobody go on at red over the crossing of the other road at a corner", () => {
    // It is red for all people, so whoever comes to a second crossing goes on only over its other half.
    const lit = createJunctionLights(roads, nodes, street.signals, base, {
      ...{ crossings: plan.crossings, phases: plan.signals },
      light: () => "red",
    });
    const { walk } = roads;
    /** How many people stop between two crossings, by the turn between them. */
    const count = { straight: { stop: 0, goOn: 0 }, corner: { stop: 0, goOn: 0 } };
    walk.links.forEach((edges, vertex) => {
      const lights = edges.filter((edge) => plan.crossings.has(edge));
      const crossings = edges.filter((edge) => walk.edges[edge]?.crossing);
      const from = (edge: number) => {
        const { a, b } = walk.edges[edge] as (typeof walk.edges)[number];
        const other = a === vertex ? b : a;
        const [x, z] = [walk.xs[other] as number, walk.zs[other] as number];
        return Math.atan2(x - (walk.xs[vertex] as number), z - (walk.zs[vertex] as number));
      };
      for (const to of lights)
        for (const edge of crossings) {
          if (edge === to) continue;
          const { b, length } = walk.edges[edge] as (typeof walk.edges)[number];
          // The other ways are closed, so everybody comes to the second crossing.
          const closed = (one: number) => one !== to;
          const person = createPedestrian(1, edge, length - 0.01, b === vertex, 1.4, 0.3, 7);
          stepPedestrians(walk, [person], 1 / 30, {
            ...{ random: () => 0.5, walkLight: lit.walkLight, closed },
            ...{ insideFootprint: () => false, cars: [], pushers: [], boxes: [] },
          });
          expect(person.edge).toBe(to);
          const kind = Math.cos(from(to) - from(edge)) < -0.8 ? "straight" : "corner";
          count[kind][person.waited > 0 ? "stop" : "goOn"]++;
        }
    });
    // 30 crossings in two halves, from both sides; two corners from both sides, and one with a light on
    // one side only.
    expect(count).toEqual({ straight: { stop: 0, goOn: 60 }, corner: { stop: 5, goOn: 0 } });
  });

  it("takes lights as they are where no road graph or main road helps", () => {
    const signal = { x: 0, z: 0, heading: 0, kind: "car", group: 1 } as const;
    const lone = planSignals(graph, { signals: [signal], signalApproaches: [[100, 0, 1]] });
    expect([lone.signals, lone.approaches]).toEqual([[{ group: 1, offset: 0 }], [[100, 0, 1]]]);
    const nowhere = planSignals(graph, { signals: [signal], signalApproaches: [[7, 0, 1]] });
    expect([nowhere.signals, nowhere.offsets.size]).toEqual([[{ group: 1, offset: 0 }], 0]);
  });
});

test("REQ-041 a car waits at the red light and drives through once its signal is knocked dark", () => {
  const crossing = junction({ yieldTo: [] });
  const junctions = createJunctionLights(crossing, [100], [{ x: -6, z: 4 }], () => "red");
  const input = { obstacles: [], trafficLightState: junctions.lights, pick: () => 0 };
  const drive = (cars: ReturnType<typeof createCar>[], seconds: number) => {
    for (let step = 0; step < seconds * 30; step++)
      cars = stepTraffic(crossing, cars, 1 / 30, input);
    return cars;
  };
  const start = createCar(
    crossing,
    { id: 1, lane: 0, s: 0, speed: 13, variant: 0, paint: 0 },
    () => 0,
  );
  const [waiting] = drive([start], 20);
  expect(waiting?.lane).toBe(0);
  expect(waiting?.speed).toBeLessThan(0.05);
  junctions.darken(0);
  const [gone] = drive(waiting ? [waiting] : [], 8);
  expect(gone?.lane).toBe(4);
});
