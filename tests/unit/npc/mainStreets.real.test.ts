// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026, REQ-091 on the shipped map: Wasserburger Landstraße is busy with the most cars, and it stays
// so: no jam without an end, and no two cars in one place.
import { expect, it } from "vitest";
import { boxGap } from "../../../src/cars/collision";
import { TRAFFIC_SHARE, trafficShares } from "../../../src/npc/graph";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { CAR_RING, MOST_CARS, PEDESTRIAN_RING } from "../../../src/npc/spawn";
import { carPose } from "../../../src/npc/traffic";
import { signalGroups } from "../../../src/street/approaches";
import { carAspect } from "../../../src/street/signals";
import { loadRealWorld } from "../police/realWorld";

const DT = 1 / 30;
const world = loadRealWorld();
const groupOf = signalGroups(world.street.signalApproaches);
const shares = trafficShares(world.graph);
/** Beside Wasserburger Landstraße. */
const PLACE = { x: 144, z: -293 };

/** This many seconds with the most cars, without people; calls `each` once per second. */
function traffic(seconds: number, each: (npc: ReturnType<typeof createNpcSimulation>) => void) {
  let now = 0;
  const npc = createNpcSimulation(world.graph, {
    seed: 1,
    insideFootprint: world.collider.insideFootprint,
    trafficLightState: (node, heading) => {
      const group = groupOf(node, heading);
      const aspect = group === undefined ? "off" : carAspect(now, group);
      return aspect === "redAmber" ? "red" : aspect;
    },
    carRing: { ...CAR_RING, target: MOST_CARS },
    pedestrianRing: { ...PEDESTRIAN_RING, target: 0 },
  });
  for (let i = 0; i < seconds / DT; i++) {
    now = i * DT;
    npc.step(DT, PLACE);
    if (i % 30 === 0) each(npc);
  }
  return npc;
}

it("Wasserburger Landstraße is busy in both directions for ten minutes, and nobody stands for good", () => {
  const near = { east: 0, west: 0 };
  const stood = new Map<number, number>();
  let [longest, samples, touching] = [0, 0, 0];
  traffic(600, ({ cars, carBoxes }) => {
    samples += 1;
    for (const car of cars) {
      const { x, z, heading } = carPose(world.graph, car);
      const time = car.speed < 0.1 ? (stood.get(car.id) ?? 0) + 1 : 0;
      stood.set(car.id, time);
      longest = Math.max(longest, time);
      if (shares[car.lane] !== TRAFFIC_SHARE.main || Math.hypot(x - PLACE.x, z - PLACE.z) > 100)
        continue;
      near[Math.sin(heading) > 0 ? "east" : "west"] += 1;
    }
    const boxes = carBoxes();
    boxes.forEach((one, i) => {
      for (const other of boxes.slice(i + 1))
        if (Math.hypot(one.x - other.x, one.z - other.z) < 6 && boxGap(one, other) <= 0)
          touching += 1;
    });
  });
  expect(near.east / samples).toBeGreaterThan(4);
  expect(near.west / samples).toBeGreaterThan(4);
  // The longest wait is in a side street without a light, for a gap between the cars of the busy one.
  expect(longest).toBeLessThan(180);
  expect(touching).toBe(0);
}, 120_000);

it("the same seed has the same cars", () => {
  const [one, two] = [0, 1].map(() => JSON.stringify(traffic(20, () => undefined).cars));
  expect(one).toBe(two);
}, 60_000);
