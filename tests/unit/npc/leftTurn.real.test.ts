// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026 on the shipped map, with its lights: a car that turns left or round at green looks only at
// the junctions that it crosses. Another one at the far end of its new street once stopped all traffic.
import { beforeAll, expect, it } from "vitest";
import { createJunctionLights, planSignals } from "../../../src/npc/lights";
import { signalGroups } from "../../../src/street/approaches";
import { carAspect, pedAspect } from "../../../src/street/signals";
import { loadRealWorld } from "../police/realWorld";
import { trafficAt, type RealWorld } from "./crashWorld";

const DT = 1 / 30;
let world: RealWorld;
beforeAll(() => {
  world = loadRealWorld();
}, 60_000);

/** The lights of the map; `now` tells the seconds since the start. */
function lightsOf({ graph, street }: RealWorld, now: () => number) {
  const plan = planSignals(graph, street);
  const groupOf = signalGroups(plan.approaches);
  return createJunctionLights(
    graph,
    street.signalApproaches.map(([node]) => node),
    street.signals,
    (node, heading) => {
      const group = groupOf(node, heading);
      if (group === undefined) return "off";
      const aspect = carAspect(now() - (plan.offsets.get(node) ?? 0), group);
      return aspect === "redAmber" ? "red" : aspect;
    },
    {
      crossings: plan.crossings,
      phases: plan.signals,
      light: (signal) => {
        const { group, offset } = plan.signals[signal] as (typeof plan.signals)[number];
        return pedAspect(now() - offset, group);
      },
    },
  );
}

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
    layer.update(DT, at, camera);
  }
  expect(layer.simulation.time).toBeCloseTo(40, 6);
  expect(layer.simulation.cars.length).toBeGreaterThan(5);
});
