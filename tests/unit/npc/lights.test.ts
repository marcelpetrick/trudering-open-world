// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseRoadGraph } from "../../../src/npc/graph";
import type { StreetLifeData } from "../../../src/street/furniture";
import { createJunctionLights, JUNCTION_REACH, nodeCentres } from "../../../src/npc/lights";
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

test("REQ-041 the shipped slice has 12 junctions with lights (both REQ-049 circles), and each signal has one", () => {
  const world = new URL("../../../web/public/world/turnerschule/", import.meta.url);
  const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, world), "utf8"));
  const street = read("streetlife.json") as StreetLifeData;
  const junctions = createJunctionLights(
    parseRoadGraph(read("roadgraph.json")),
    street.signalApproaches.map(([node]) => node),
    street.signals,
    base,
  );
  expect(new Set(junctions.junctionOfSignal).size).toBe(12);
  expect(junctions.junctionOfSignal).not.toContain(-1);
  expect(junctions.junctionOfSignal).toHaveLength(167);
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
