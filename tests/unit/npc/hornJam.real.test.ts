// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-078 on the shipped map: the player blocks a street for good. In a jam of at least ten cars only
// who stands right before the player honks, then gives up, and the same seed gives the same honks. The
// limits for many drivers with a reason of their own are in horns.test.ts.
import { beforeAll, describe, expect, it } from "vitest";
import { redHatchback } from "../../../src/car/spec";
import { MANNERS } from "../../../src/npc/hornRules";
import type { NpcEvent } from "../../../src/npc/simulation";
import { carPose } from "../../../src/npc/traffic";
import { signalGroups } from "../../../src/street/approaches";
import { carAspect } from "../../../src/street/signals";
import { loadRealWorld } from "../police/realWorld";
import { picture } from "./alone";
import { trafficAt, type RealWorld } from "./crashWorld";

const DT = 1 / 30;
let world: RealWorld;
beforeAll(() => {
  world = loadRealWorld();
}, 60_000);

/** The player stands across the street ahead of the traffic near (x, z) for `seconds`. */
function jam(x: number, z: number, seed: number, seconds: number) {
  const groupOf = signalGroups(world.street.signalApproaches);
  let now = 0;
  const honks: NpcEvent[] = [];
  const { layer, camera } = trafficAt(
    world,
    { x, z },
    {
      seed,
      carRing: { min: 10, max: 140, despawn: 250, target: 24 },
      trafficLightState: (node, heading) => {
        const group = groupOf(node, heading);
        const aspect = group === undefined ? "off" : carAspect(now, group);
        return aspect === "redAmber" ? "red" : aspect;
      },
      onHonk: (event) => honks.push(event),
    },
  );
  const step = (car?: { x: number; z: number; heading: number; speed: number }) => {
    now += DT;
    picture(layer, DT, { x, z, ...(car && { car, vehicle: redHatchback }) }, camera);
  };
  for (let t = 0; t < 10; t += DT) step();
  const { simulation } = layer;
  const free = honks.length;
  // Ten cars queue on the longest street near the place, and the player stands across it before them.
  const queue = simulation.cars.slice(0, 10);
  const lanes = world.graph.lanes.flatMap((lane, index) => {
    const far = Math.hypot((lane.xs[0] ?? 0) - x, (lane.zs[0] ?? 0) - z);
    return !lane.junction && far < 140 ? [{ index, length: lane.length }] : [];
  });
  const [street] = lanes.sort((a, b) => b.length - a.length);
  const [first] = queue;
  if (!street || !first || queue.length < 10) throw new Error("no jam");
  queue.forEach((car, i) => {
    const s = Math.min(100, street.length - 8) - 8 * (i + 1);
    Object.assign(car, { lane: street.index, s, speed: 0, route: [], pass: undefined, shift: 0 });
  });
  const place = carPose(world.graph, { ...first, s: first.s + 6, shift: 1.5, drift: 0 });
  const player = { x: place.x, z: place.z, heading: place.heading + Math.PI / 2, speed: 0 };
  let most = 0;
  for (let t = 0; t < seconds; t += DT) {
    step(player);
    most = Math.max(most, simulation.cars.filter(({ speed }) => speed < 0.5).length);
  }
  return { honks, free, most, player };
}

describe("REQ-078 a jam on the shipped map", () => {
  it.each([
    [-83, -89, 1],
    [164, -311, 2],
    [300, 300, 3],
  ] as const)(
    "at (%d, %d), seed %d",
    (x, z, seed) => {
      const { honks, free, most, player } = jam(x, z, seed, 180);
      // Nobody honks while the traffic runs by itself, but for one who sleeps at a green light.
      expect(free).toBeLessThanOrEqual(1);
      expect(honks.length).toBeGreaterThan(0);
      expect(most).toBeGreaterThanOrEqual(10);
      // The cars behind the first one queue behind a car, not behind the player.
      const longest = Math.max(...Object.values(MANNERS).map(({ ladder }) => ladder.length));
      const waiting = honks.filter(({ reason }) => reason === "blocked" || reason === "green");
      const drivers = [...new Set(waiting.map(({ id }) => id))];
      // Later others come to the front, as the first ones find a way past. Who queues behind them, 8 m
      // farther back, says nothing.
      const far = waiting.map((one) => Math.hypot(one.x - player.x, one.z - player.z));
      expect(Math.max(...far)).toBeLessThan(12);
      const inMinute = waiting.map(
        ({ time }) => waiting.filter((one) => one.time >= time && one.time < time + 60).length,
      );
      expect(Math.max(...inMinute)).toBeLessThanOrEqual(4);
      expect(drivers.flatMap((id) => waiting.filter((one) => one.id === id))).toEqual(waiting);
      expect(honks.length).toBeLessThanOrEqual(drivers.length * longest + free);
    },
    60_000,
  );

  it("sounds the same with the same seed", () => {
    expect(jam(-83, -89, 1, 60).honks).toEqual(jam(-83, -89, 1, 60).honks);
  }, 60_000);
});
