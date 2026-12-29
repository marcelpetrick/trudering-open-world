// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026, REQ-091 on the shipped map with the lights of the game: Wasserburger Landstraße is busy with
// the most cars, and it stays so: no jam without an end, and no two cars in one place.
import { expect, it } from "vitest";
import { boxGap } from "../../../src/cars/collision";
import { busyPlaces } from "../../../src/npc/crowd";
import { joinCutEnds } from "../../../src/npc/cutEnds";
import { TRAFFIC_SHARE, trafficShares } from "../../../src/npc/graph";
import { LEVELS } from "../../../src/npc/levels";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { CAR_RING, PEDESTRIAN_RING } from "../../../src/npc/spawn";
import { carPose } from "../../../src/npc/traffic";
import { loadRealWorld } from "../police/realWorld";
import { worldJson } from "../worldFile";
import { lightsOf } from "./realLights";

const DT = 1 / 30;
const world = loadRealWorld();
/** The streets as the traffic of the game has them. */
const graph = joinCutEnds(world.graph);
const shares = trafficShares(graph);
const { places } = worldJson("shops.json") as { places: Parameters<typeof busyPlaces>[0] };
const crowded = busyPlaces(places, world.street.busStops);
const [START, , MOST] = LEVELS.high;
/** So long (s) the lights need for one round. */
const CYCLE = 42;
/** Beside Wasserburger Landstraße. */
const PLACE = { x: 144, z: -293 };
/** East of the junction where the cars of a side street once stood for minutes, at (499, -143). */
const EAST = { x: 620, z: -76 };

interface Scene {
  readonly place: { readonly x: number; readonly z: number };
  readonly seed: number;
  readonly people: boolean;
}

/** This many seconds on the last level; calls `each` once per second. */
function traffic(
  seconds: number,
  { place, seed, people }: Scene,
  each?: (npc: ReturnType<typeof createNpcSimulation>) => void,
) {
  let now = 0;
  const { lights, walkLight } = lightsOf(world, () => now);
  const npc = createNpcSimulation(graph, {
    seed,
    busyPlaces: crowded,
    insideFootprint: world.collider.insideFootprint,
    trafficLightState: lights,
    walkLight,
    carRing: { ...CAR_RING, target: START.cars },
    pedestrianRing: { ...PEDESTRIAN_RING, target: people ? START.people : 0 },
  });
  npc.want({ cars: MOST?.cars ?? 0, people: people ? (MOST?.people ?? 0) : 0 }, true);
  for (let i = 0; i < seconds / DT; i++) {
    now = i * DT;
    npc.step(DT, place);
    if (i % 30 === 0) each?.(npc);
  }
  return npc;
}

/** Notes how long (s) each car stands; `longest` is the most so far. */
function createWatch() {
  const stood = new Map<number, number>();
  const watch = {
    longest: 0,
    see({ cars }: Pick<ReturnType<typeof createNpcSimulation>, "cars">) {
      for (const { id, speed } of cars) {
        const time = speed < 0.1 ? (stood.get(id) ?? 0) + 1 : 0;
        stood.set(id, time);
        watch.longest = Math.max(watch.longest, time);
      }
    },
  };
  return watch;
}

it("Wasserburger Landstraße is busy in both directions for six minutes, and nobody stands for good", () => {
  const near = { east: 0, west: 0 };
  const watch = createWatch();
  let [samples, touching] = [0, 0];
  traffic(360, { place: PLACE, seed: 1, people: false }, (npc) => {
    samples += 1;
    watch.see(npc);
    for (const car of npc.cars) {
      const { x, z, heading } = carPose(graph, car);
      if (shares[car.lane] !== TRAFFIC_SHARE.main || Math.hypot(x - PLACE.x, z - PLACE.z) > 100)
        continue;
      near[Math.sin(heading) > 0 ? "east" : "west"] += 1;
    }
    const boxes = npc.carBoxes();
    boxes.forEach((one, i) => {
      for (const other of boxes.slice(i + 1))
        if (Math.hypot(one.x - other.x, one.z - other.z) < 6 && boxGap(one, other) <= 0)
          touching += 1;
    });
  });
  expect(near.east / samples).toBeGreaterThan(4);
  expect(near.west / samples).toBeGreaterThan(4);
  // The link at (156, -304) has one place, for about one car in each cycle, and the queues of two streets
  // take turns there: the second car of a queue stands for up to 182 s.
  expect(watch.longest).toBeLessThan(5 * CYCLE);
  expect(touching).toBe(0);
}, 120_000);

// The cars of the main street once took every free place behind the junction at (499, -143). With this
// seed a car of the side street stood there from second 41 to second 261.
it("a car of a side street gets its turn within two minutes, with people on foot", () => {
  const watch = createWatch();
  const npc = traffic(180, { place: EAST, seed: 11, people: true }, (one) => {
    watch.see(one);
  });
  expect(npc.pedestrians.length).toBeGreaterThan(START.people);
  expect(watch.longest).toBeLessThan(120);
}, 60_000);

it("the same seed has the same cars", () => {
  const scene = { place: PLACE, seed: 1, people: false };
  const [one, two] = [0, 1].map(() => JSON.stringify(traffic(20, scene).cars));
  expect(one).toBe(two);
}, 60_000);
