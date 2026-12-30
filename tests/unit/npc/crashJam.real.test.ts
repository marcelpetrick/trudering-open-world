// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: a crash of a traffic car makes no jam on the shipped map: the car drives on, and nobody
// stands for a minute. Before, the cars behind the wreck stood for 141, 189 and 223 s in the first
// three cases.
import { beforeAll, describe, expect, it } from "vitest";
import { redHatchback } from "../../../src/car/spec";
import { signalGroups } from "../../../src/street/approaches";
import { carAspect } from "../../../src/street/signals";
import { loadRealWorld } from "../police/realWorld";
import { ONE, picture } from "./alone";
import { meetingPose, trafficAt, type Meeting, type RealWorld } from "./crashWorld";

const DT = 1 / 30;
let world: RealWorld;
beforeAll(() => {
  world = loadRealWorld();
}, 60_000);

/** The longest stop (s) of a traffic car in 240 s after a crash at a place that the player sees. */
function longestStop(x: number, z: number, seed: number, from: Meeting["from"], kmh: number) {
  const groupOf = signalGroups(world.street.signalApproaches);
  let now = 0;
  const { layer, camera } = trafficAt(
    world,
    { x, z },
    {
      seed,
      trafficLightState: (node, heading) => {
        const group = groupOf(node, heading);
        const aspect = group === undefined ? "off" : carAspect(now, group);
        return aspect === "redAmber" ? "red" : aspect;
      },
    },
  );
  const step = () => {
    now += DT;
    picture(layer, DT, { x, z }, camera);
  };
  for (let t = 0; t < 20; t += DT) step();
  const { simulation } = layer;
  const far = (i: number) => {
    const box = simulation.carBoxes()[i];
    return box ? Math.hypot(box.x - x, box.z - z) : Infinity;
  };
  const nearest = simulation.cars.map((_, i) => i).reduce((a, b) => (far(b) < far(a) ? b : a));
  const car = simulation.cars[nearest];
  if (!car) throw new Error("no car");
  const pose = meetingPose(world.graph, car, redHatchback, { from, aside: 0.5 }, -0.1);
  layer.collideCar({ ...pose, speed: kmh / 3.6 }, redHatchback, ONE);
  expect(simulation.wrecks).toHaveLength(1);
  const stood = new Map<number, number>();
  let longest = 0;
  for (let t = 0; t < 240; t += DT) {
    step();
    for (const { id, speed } of simulation.cars) {
      const seconds = speed < 0.1 ? (stood.get(id) ?? 0) + DT : 0;
      stood.set(id, seconds);
      longest = Math.max(longest, seconds);
    }
  }
  return { longest, drove: simulation.wrecks.length === 0 };
}

describe("REQ-068 traffic after a crash on the shipped map", () => {
  it.each([
    [-83, -89, 1, "rear", 40],
    [-257, 962, 1, "rear", 40],
    [300, 300, 3, "rear", 40],
    [-1967, 807, 3, "side", 25],
    // A street in pieces of 1 to 7 m: the car finds its way back over several of them.
    [164, -311, 1, "rear", 40],
    [164, -311, 2, "side", 25],
  ] as const)(
    "at (%d, %d), seed %d, hit from the %s at %d km/h",
    (x, z, seed, from, kmh) => {
      const { longest, drove } = longestStop(x, z, seed, from, kmh);
      expect(drove).toBe(true);
      expect(longest).toBeLessThan(60);
    },
    60_000,
  );
});
