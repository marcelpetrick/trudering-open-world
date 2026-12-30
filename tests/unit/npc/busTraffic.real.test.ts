// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103, REQ-026 on the shipped map with the lights of the game: the school bus finds its way, touches
// nobody, stays on the street, and no queue behind it lasts.
import { expect, it } from "vitest";
import { BUGGY, BUS, RED_CAR } from "../../../src/cars/carShapes";
import { boxGap, type Box } from "../../../src/cars/collision";
import { joinCutEnds } from "../../../src/npc/cutEnds";
import {
  TRAFFIC_SHARE,
  lanePose,
  nearestOnLane,
  trafficShares,
  type Lane,
} from "../../../src/npc/graph";
import { LEVELS } from "../../../src/npc/levels";
import { longWays } from "../../../src/npc/longWays";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { CAR_RING, PEDESTRIAN_RING } from "../../../src/npc/spawn";
import { loadRealStops } from "../riders/realStops";
import { loadRealWorld } from "../police/realWorld";
import { alone } from "./alone";
import { lightsOf } from "./realLights";

const DT = 1 / 30;
const world = loadRealWorld();
const { surfaceAt } = loadRealStops().world;
const graph = joinCutEnds(world.graph);
const shares = trafficShares(graph);
const body = { halfLength: 5, halfWidth: 1.25, front: 2.7, rear: -2.5 };
const ways = longWays(graph, body, surfaceAt);
const [START, , MOST] = LEVELS.high;
/** Beside Wasserburger Landstraße, and as long (s) as anybody stands there without buses, too. */
const PLACE = { x: 144, z: -293 };
const MOST_WAIT = 210;

it("there are kilometres of main streets for the bus, and from each lane a way goes on", () => {
  const metres = [...ways]
    .filter((at) => !(graph.lanes[at] as Lane).junction && shares[at] === TRAFFIC_SHARE.main)
    .reduce((sum, at) => sum + (graph.lanes[at] as Lane).length, 0);
  expect(metres).toBeGreaterThan(3000);
  for (const at of ways)
    expect((graph.lanes[at] as Lane).next.some((on) => ways.has(on))).toBe(true);
});

/** How far (m) the corners of a bus are off the asphalt at most, where its lane has some. */
function overhang({ x, z, heading }: Box, lanes: readonly Lane[]) {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const corners = [1, -1].flatMap((side) => [5, -5].map((along) => [side * 1.25, along] as const));
  return Math.max(
    ...corners.map(([side, along]) => {
      const [cx, cz] = [x + along * sin + side * cos, z + along * cos - side * sin];
      const near = lanes
        .map((lane) => lanePose(lane, nearestOnLane(lane, cx, cz).s))
        .map((at) => ({ at, away: Math.hypot(at.x - cx, at.z - cz) }))
        .reduce((a, b) => (b.away < a.away ? b : a));
      if (near.away <= 1.6 || surfaceAt(near.at.x, near.at.z) !== "carriageway") return 0;
      let off = 0;
      const to = (by: number) =>
        [
          cx + ((near.at.x - cx) * by) / near.away,
          cz + ((near.at.z - cz) * by) / near.away,
        ] as const;
      while (surfaceAt(...to(off)) !== "carriageway") off += 0.25;
      return off;
    }),
  );
}

it("two buses drive among 45 cars for six minutes: they touch nobody, and nobody stands for good", () => {
  let now = 0;
  const { lights, walkLight } = lightsOf(world, () => now);
  const npc = createNpcSimulation(graph, {
    seed: 1,
    insideFootprint: world.collider.insideFootprint,
    trafficLightState: lights,
    walkLight,
    carRing: { ...CAR_RING, target: START.cars },
    pedestrianRing: { ...PEDESTRIAN_RING, target: 0 },
  });
  npc.want({ cars: MOST?.cars ?? 0, people: 0 }, true);
  for (const kind of [RED_CAR, BUGGY, BUS]) npc.admit(kind, ways);
  const seen = new Set<number>();
  let stood = new Map<number, number>();
  const most = { stood: 0, busStood: 0, buses: 0, off: 0 };
  let [touching, metres] = [0, 0];
  for (let i = 0; i < 360 / DT; i++) {
    now = i * DT;
    npc.step(DT, alone(PLACE));
    if (i % 30 !== 0) continue;
    const { cars } = npc;
    const boxes = npc.carBoxes();
    stood = new Map(
      cars.map(({ id, speed }) => [id, speed < 0.1 ? (stood.get(id) ?? 0) + 1 : 0] as const),
    );
    most.stood = Math.max(most.stood, ...stood.values());
    const buses = cars.flatMap((car, k) => (car.variant === BUS ? [{ car, k }] : []));
    most.buses = Math.max(most.buses, buses.length);
    for (const { car, k } of buses) {
      const box = boxes[k] as Box;
      seen.add(car.id);
      metres += car.speed;
      most.busStood = Math.max(most.busStood, stood.get(car.id) as number);
      expect(ways).toContain(car.lane);
      const lanes = [...(car.trail ?? []), car.lane, ...car.route].map(
        (at) => graph.lanes[at] as Lane,
      );
      most.off = Math.max(most.off, overhang(box, lanes));
      touching += boxes.filter((other, at) => at !== k && boxGap(box, other) <= 0).length;
    }
  }
  expect(most.buses).toBe(2);
  expect(seen.size).toBeGreaterThan(2);
  expect(metres).toBeGreaterThan(1000);
  expect(touching).toBe(0);
  expect(most.off).toBeLessThanOrEqual(1.5);
  expect(most.stood).toBeLessThan(MOST_WAIT);
  expect(most.busStood).toBeLessThan(90);
}, 120_000);
