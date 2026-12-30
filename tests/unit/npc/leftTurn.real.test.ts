// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026 on the shipped map, with its lights: a car that turns left or round at green looks only at
// the junctions that it crosses. Another one at the far end of its new street once stopped all traffic.
import { beforeAll, expect, it } from "vitest";
import { loadRealWorld } from "../police/realWorld";
import { picture } from "./alone";
import { trafficAt, type RealWorld } from "./crashWorld";
import { lightsOf } from "./realLights";

const DT = 1 / 30;
let world: RealWorld;
beforeAll(() => {
  world = loadRealWorld();
}, 60_000);

it.each([6, 28, 29])("REQ-026 the traffic near (470, -125) goes on for 40 s, seed %i", (seed) => {
  let now = 0;
  const { lights, walkLight } = lightsOf(world, () => now);
  const at = { x: 470, z: -125 };
  const { layer, camera } = trafficAt(world, at, {
    ...{ seed, trafficLightState: lights, walkLight },
    carRing: { min: 10, max: 140, despawn: 250, target: 24 },
    pedestrianRing: { min: 5, max: 60, despawn: 90, target: 40 },
  });
  for (let i = 0; i < 40 / DT; i++) {
    now += DT;
    picture(layer, DT, at, camera);
  }
  expect(layer.simulation.time).toBeCloseTo(40, 6);
  expect(layer.simulation.cars.length).toBeGreaterThan(5);
});
