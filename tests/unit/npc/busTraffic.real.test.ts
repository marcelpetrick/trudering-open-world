// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103, REQ-026 on the shipped map with the lights of the game: the school bus and the larger vans
// find their way, touch nobody, stay on the street, and no queue behind them lasts.
import { expect, it } from "vitest";
import { BOX_VAN, BUGGY, BUS, HIGH_VAN, RED_CAR } from "../../../src/cars/carShapes";
import { boxGap, type Box } from "../../../src/cars/collision";
import { BUS_BODY, VAN_BODY } from "../../../src/game/menuTraffic";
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
const [busWays, vanWays] = [BUS_BODY, VAN_BODY].map((body) => longWays(graph, body, surfaceAt)) as [
  ReadonlySet<number>,
  ReadonlySet<number>,
];
const [START, , MOST] = LEVELS.high;
/** Beside Wasserburger Landstraße, and as long (s) as anybody stands there without buses, too. */
const PLACE = { x: 144, z: -293 };
const MOST_WAIT = 210;
/** Between the school and Wasserburger Landstraße, with many side streets. */
const SIDE_STREETS = { x: 230, z: -330 };

it.each([
  ["the bus", busWays, 3000, 60_000],
  ["the larger vans", vanWays, 9000, 130_000],
])(
  "there are kilometres of streets for %s, and from each lane a way goes on",
  (_, ways, ...most) => {
    const metres = [true, false].map((main) =>
      [...ways]
        .filter((at) => !(graph.lanes[at] as Lane).junction)
        .filter((at) => (shares[at] === TRAFFIC_SHARE.main) === main)
        .reduce((sum, at) => sum + (graph.lanes[at] as Lane).length, 0),
    );
    expect(metres[0]).toBeGreaterThan(most[0]);
    expect(metres[1]).toBeGreaterThan(most[1]);
    for (const at of ways)
      expect((graph.lanes[at] as Lane).next.some((on) => ways.has(on))).toBe(true);
  },
);

/** How far (m) the corners of a long vehicle are off the asphalt at most, where its lane has some. */
function overhang({ x, z, heading, halfLength, halfWidth }: Box, lanes: readonly Lane[]) {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const corners = [1, -1].flatMap((side) =>
    [1, -1].map((along) => [side * halfWidth, along * halfLength] as const),
  );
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

/** Six minutes with 45 cars, among them these types. */
function drive(
  kinds: readonly number[],
  watched: readonly number[],
  ways: ReadonlySet<number>,
  place = PLACE,
  seed = 1,
) {
  let now = 0;
  const { lights, walkLight } = lightsOf(world, () => now);
  const npc = createNpcSimulation(graph, {
    seed,
    insideFootprint: world.collider.insideFootprint,
    trafficLightState: lights,
    walkLight,
    carRing: { ...CAR_RING, target: START.cars },
    pedestrianRing: { ...PEDESTRIAN_RING, target: 0 },
  });
  npc.want({ cars: MOST?.cars ?? 0, people: 0 }, true);
  for (const kind of kinds) npc.admit(kind, kind === BUS ? busWays : vanWays);
  const seen = new Set<number>();
  let stood = new Map<number, number>();
  const most = { stood: 0, longStood: 0, long: 0, off: 0 };
  let [touching, metres] = [0, 0];
  for (let i = 0; i < 360 / DT; i++) {
    now = i * DT;
    npc.step(DT, alone(place));
    if (i % 30 !== 0) continue;
    const { cars } = npc;
    const boxes = npc.carBoxes();
    stood = new Map(
      cars.map(({ id, speed }) => [id, speed < 0.1 ? (stood.get(id) ?? 0) + 1 : 0] as const),
    );
    most.stood = Math.max(most.stood, ...stood.values());
    const long = cars.flatMap((car, k) => (watched.includes(car.variant) ? [{ car, k }] : []));
    most.long = Math.max(most.long, long.length);
    for (const { car, k } of long) {
      const box = boxes[k] as Box;
      seen.add(car.id);
      metres += car.speed;
      most.longStood = Math.max(most.longStood, stood.get(car.id) as number);
      expect(ways).toContain(car.lane);
      const lanes = [...(car.trail ?? []), car.lane, ...car.route].map(
        (at) => graph.lanes[at] as Lane,
      );
      most.off = Math.max(most.off, overhang(box, lanes));
      touching += boxes.filter((other, at) => at !== k && boxGap(box, other) <= 0).length;
    }
  }
  return { ...most, seen: seen.size, touching, metres };
}

it("two buses drive among 45 cars for six minutes: they touch nobody, and nobody stands for good", () => {
  const all = drive([RED_CAR, BUGGY, BUS], [BUS], busWays);
  expect(all.long).toBe(2);
  expect(all.seen).toBeGreaterThan(2);
  expect(all.metres).toBeGreaterThan(1000);
  expect(all.touching).toBe(0);
  expect(all.off).toBeLessThanOrEqual(1.5);
  expect(all.stood).toBeLessThan(MOST_WAIT);
  expect(all.longStood).toBeLessThan(90);
}, 120_000);

// As there are few of them, two rounds: together the vans drive more than 3 km. In these two rounds
// enough vans come by; some others have fewer.
it.each([1, 4])(
  "the larger vans drive among them just as well, round %i",
  (seed) => {
    const vans = [HIGH_VAN, BOX_VAN];
    const all = drive([RED_CAR, BUGGY, BUS, ...vans], vans, vanWays, SIDE_STREETS, seed);
    expect(all.long).toBeGreaterThan(2);
    expect(all.seen).toBeGreaterThan(8);
    expect(all.metres).toBeGreaterThan(1500);
    expect(all.touching).toBe(0);
    expect(all.off).toBeLessThanOrEqual(0.5);
    expect(all.stood).toBeLessThan(MOST_WAIT);
    expect(all.longStood).toBeLessThan(90);
  },
  120_000,
);
