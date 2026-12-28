// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090, CR-13.3 on the shipped map: the bus does not stand exactly at its place, the player changes
// the vehicle with riders aboard, or the bus burns. The riders find a way to the paths all the same:
// round what stands there, and never through a fence, a tree or a house.
import { expect, it } from "vitest";
import { bus as BUS } from "../../../src/car/busSpec";
import type { Box } from "../../../src/cars/collision";
import { lanePose, type Lane, type Pose } from "../../../src/npc/graph";
import type { Spot } from "../../../src/police/footpath";
import { clearOfWalls } from "../../../src/police/space";
import { berthAt, besidePose, type Stop } from "../../../src/riders/stops";
import { loadRealWorld } from "../police/realWorld";
import { loadRealStops } from "./realStops";
import { createRide, type Ride } from "./ride";

/** Other work may keep the machine busy. */
const SLOW = 400_000;
/**
 * Everybody is on a path after this time (s). Where the bus burns or is changed, the next path may be
 * 60 m away.
 */
const IN_TIME = { stop: 60, anywhere: 90 };
const { world, stops, start } = loadRealStops();
const { grid } = loadRealWorld();
const BUS_SIZE = { long: BUS.length / 2, wide: BUS.width / 2 };
const hasRoom = (pose: Pose) => clearOfWalls(grid, pose, 0, BUS_SIZE);

function newRide(): Ride {
  const ride = createRide({ ...world, stops, seed: 1 }, start);
  ride.now.sees = false;
  ride.find();
  return ride;
}
/** The bus is there from now on. False when its doors stay shut: nobody is there, or no door is free. */
function arrive(ride: Ride, pose: Pose): boolean {
  ride.now.bus = { ...pose, speed: 0 };
  ride.run(1);
  return ride.crew.state.stage !== "driving";
}

/** Watches these people for so long: who is not on a path at its end, and who was in a solid thing. */
function watch(ride: Ride, ids: readonly number[], seconds: number) {
  const through = new Set<number>();
  let steps = 0;
  const isDone = () => ids.every((id) => ride.joined.some((one) => one.id === id));
  while (!isDone() && steps < seconds * 60) {
    ride.step();
    if (steps++ % 3 !== 0) continue;
    for (const { id, x, z, pace } of ride.crew.guests())
      if (pace > 0 && ids.includes(id) && !world.free(x, z, 0.05)) through.add(id);
  }
  const stuck = ids.filter((id) => !ride.joined.some((one) => one.id === id));
  return { through: through.size, stuck: stuck.length };
}

it.each([
  { name: "3 m short of its place", ahead: -3, right: 0, least: 40 },
  { name: "5 m short of its place", ahead: -5, right: 0, least: 40 },
  { name: "0.6 m nearer to the kerb", ahead: 0, right: 0.6, least: 35 },
])("the riders walk on when the bus stands $name", { timeout: SLOW }, ({ ahead, right, least }) => {
  const ride = newRide();
  const found: string[] = [];
  let riders = 0;
  let visits = 0;
  stops.forEach((stop, index) => {
    if (!stop.berth) return;
    const pose = { ...berthAt(stop.berth), ...besidePose(berthAt(stop.berth), ahead, right) };
    if (!hasRoom(pose)) return;
    const before = ride.aboard();
    if (!arrive(ride, pose)) return;
    const waiting = ride.crew.waiting.find((group) => group.stop === index)?.ids ?? [];
    ride.events.length = 0;
    const { through, stuck } = watch(ride, before, IN_TIME.stop);
    if (through + stuck > 0)
      found.push(`stop ${index}: ${stuck} stuck, ${through} through something solid`);
    ride.until(() => ride.crew.state.stage === "served", 120);
    ride.run(1);
    // Nobody who waits is left behind either.
    if (ride.who("on").length < waiting.length) found.push(`stop ${index}: not all got on`);
    riders += before.length;
    visits += 1;
  });
  expect(found).toEqual([]);
  expect(visits).toBeGreaterThanOrEqual(least);
  expect(riders).toBeGreaterThan(100);
});

/** Lanes long enough for a bus between two crossings. */
const lanes = world.graph.lanes.filter(({ junction, length }) => !junction && length > 25);
/**
 * People get on at many stops, and each time the bus stands somewhere else on the map when `leave`
 * takes it from them.
 */
function putOut(leave: (ride: Ride, pose: Pose) => void) {
  const ride = newRide();
  const found: string[] = [];
  let riders = 0;
  stops.forEach((stop: Stop, index) => {
    if (!stop.berth || !arrive(ride, berthAt(stop.berth))) return;
    ride.until(() => ride.crew.state.stage === "served", 120);
    ride.run(1);
    const ids = ride.aboard();
    const lane = lanes[(index * 37 + 11) % lanes.length] as Lane;
    const pose = lanePose(lane, lane.length / 2);
    if (ids.length === 0 || !hasRoom(pose)) return;
    ride.now.bus = { ...pose, speed: 0 };
    ride.step();
    ride.now.player = pose;
    ride.now.sees = true;
    leave(ride, pose);
    const { through, stuck } = watch(ride, ids, IN_TIME.anywhere);
    if (through + stuck > 0) {
      const at = `${pose.x.toFixed(0)}, ${pose.z.toFixed(0)}`;
      found.push(`${at}: ${stuck} stuck, ${through} through something solid`);
    }
    riders += ids.length;
    Object.assign(ride.now, { fire: undefined, threats: [], sees: false, driven: true });
  });
  return { found, riders };
}

it("the riders go round the vehicle that takes the place of the bus", { timeout: SLOW }, () => {
  const car = (pose: Pose): Box => ({ ...pose, halfLength: 2, halfWidth: 0.9 });
  const { found, riders } = putOut((ride, pose) => {
    ride.now.bus = undefined;
    ride.now.threats = [{ ...car(pose), speed: 0 }];
  });
  expect(found).toEqual([]);
  expect(riders).toBeGreaterThan(150);
});

it("the riders go round fences and houses when the bus burns", { timeout: SLOW }, () => {
  const { found, riders } = putOut((ride, { x, z }: Spot) => {
    ride.now.fire = { x, z };
    ride.now.driven = false;
  });
  expect(found).toEqual([]);
  expect(riders).toBeGreaterThan(150);
});
