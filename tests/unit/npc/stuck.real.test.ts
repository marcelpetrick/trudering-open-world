// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068 on the shipped map: the player never sticks to a car that was hit. In v0.23.0 the buggy stood
// at 0 km/h for more than 7 s at full throttle after it hit a car on the start street at 30 km/h.
import { expect, it } from "vitest";
import { VEHICLES } from "../../../src/car/spec";
import { bodyHeading } from "../../../src/cars/flight";
import { carPose, halfLength } from "../../../src/npc/traffic";
import { loadRealWorld } from "../police/realWorld";
import { ONE, picture } from "./alone";
import { STEP, drive, meetingPose, trafficAt, type Meeting } from "./crashWorld";
import { hitAt } from "./fixtures";

const world = loadRealWorld();
const [x = 0, , z = 0] = world.carSpawn;
const MEETINGS: Meeting[] = [
  { from: "rear", aside: 0 },
  { from: "rear", aside: 1.2 },
  { from: "rear", aside: -1.2 },
  { from: "front", aside: 0.6 },
  { from: "side", aside: 0 },
];

/** The first traffic car without another one close by, which would hold the vehicle from behind. */
function alone({ simulation }: ReturnType<typeof trafficAt>["layer"]) {
  const poses = simulation.cars.map((car) => carPose(world.graph, car));
  const car = simulation.cars.find((_, i) =>
    poses.every((other, k) => {
      const here = poses[i] ?? other;
      return k === i || Math.hypot(other.x - here.x, other.z - here.z) > 15;
    }),
  );
  if (!car) throw new Error("No traffic at the start.");
  return car;
}

/**
 * Full throttle for 5 s against a car near the start: the longest stand (s) on the first 10 m, before
 * any house is in the way, and how far (m) the vehicle comes.
 */
function push(spec: (typeof VEHICLES)[number], kmh: number, meeting: Meeting) {
  const scene = trafficAt(world, { x, z }, { seed: 1 });
  for (let i = 0; i < 40; i++) picture(scene.layer, 0.25, { x, z }, scene.camera);
  const car = alone(scene.layer);
  const start = meetingPose(world.graph, car, spec, meeting);
  let [still, longest, way] = [0, 0, 0];
  drive(scene, start, kmh, spec, 5, ({ car }) => {
    way = Math.max(way, Math.hypot(car.x - start.x, car.z - start.z));
    still = Math.abs(car.speed) < 0.3 && way < 10 ? still + STEP : 0;
    longest = Math.max(longest, still);
  });
  return { longest, way };
}

/** The touch of the bicycle moves no car (REQ-093). */
const PUSHING = VEHICLES.filter(({ soft }) => !soft);

it.each(PUSHING.flatMap((spec) => [3, 30].map((kmh) => ({ id: spec.id, spec, kmh }))))(
  "$id at $kmh km/h pushes a traffic car away or slides along it at full throttle (REQ-068)",
  ({ spec, kmh }) => {
    for (const meeting of MEETINGS) {
      const { longest, way } = push(spec, kmh, meeting);
      expect(longest, JSON.stringify(meeting)).toBeLessThan(1);
      expect(way, JSON.stringify(meeting)).toBeGreaterThan(3);
    }
  },
  60_000,
);

/**
 * The vehicle stands at the rear of a hit car that has come to rest, and starts with full throttle:
 * how far (m) it comes in 5 s. `rise` is the slope that it climbs, on grass or on the street.
 */
function start(spec: (typeof VEHICLES)[number], throttle: 1 | -1, rise: number, grass: boolean) {
  const scene = trafficAt(world, { x, z }, { seed: 1 });
  const { simulation } = scene.layer;
  for (let i = 0; i < 40; i++) picture(scene.layer, 0.25, { x, z }, scene.camera);
  const car = alone(scene.layer);
  const at = carPose(world.graph, car);
  const [sin, cos] = [Math.sin(at.heading), Math.cos(at.heading)];
  const rear = [at.x - sin * halfLength(car), at.z - cos * halfLength(car)] as const;
  simulation.throwCar(car, 0, hitAt(rear, [-sin, -cos], 5), true, ONE);
  for (let i = 0; i < 90; i++) picture(scene.layer, STEP, { x, z }, scene.camera);
  const [wreck] = simulation.wrecks;
  if (!wreck?.body.resting) throw new Error("The car does not rest.");
  const ahead = bodyHeading(wreck.body);
  const [dx, dz] = [Math.sin(ahead), Math.cos(ahead)];
  const reach = wreck.body.halfLength + spec.length / 2;
  const pose = {
    x: wreck.body.x - dx * reach,
    z: wreck.body.z - dz * reach,
    heading: throttle === 1 ? ahead : ahead + Math.PI,
  };
  const end = drive(scene, pose, 0, spec, 5, () => undefined, throttle, {
    surfaceAt: () => (grass ? "other" : "carriageway"),
    road: {
      surfaceAt: () => (grass ? "other" : "carriageway"),
      groundAt: (px: number, pz: number) => rise * ((px - pose.x) * dx + (pz - pose.z) * dz),
    },
  });
  return Math.hypot(end.car.x - pose.x, end.car.z - pose.z);
}

// Uphill on grass is left out: the red car is too weak there to push another car (A-68).
it.each(PUSHING)(
  "$id starts from standstill against a hit car at rest, forwards and backwards (REQ-068)",
  (spec) => {
    for (const throttle of [1, -1] as const) {
      expect(start(spec, throttle, 0, false), `street ${throttle}`).toBeGreaterThan(5);
      expect(start(spec, throttle, 0, true), `grass ${throttle}`).toBeGreaterThan(1);
      expect(start(spec, throttle, 0.1, false), `uphill ${throttle}`).toBeGreaterThan(3);
    }
  },
  60_000,
);
