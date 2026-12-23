// SPDX-License-Identifier: GPL-3.0-or-later
/** A straight test street with a driver of the police car, for the tests of REQ-051. */
import { createCarCollisionGrid, type CollisionRing } from "../../../src/car/collision";
import type { RoadGraph } from "../../../src/npc/graph";
import { createRng } from "../../../src/npc/rng";
import type { ChasePhase } from "../../../src/police/chase";
import {
  createPoliceDriver,
  type PolicePose,
  type PoliceView,
  type PoliceWorld,
} from "../../../src/police/drive";
import { steps } from "../../../src/police/rules";
import { graphOf, lane } from "../npc/fixtures";

export type Box = PoliceView["boxes"][number];

/** One street from z = -600 to 600: southwards at x = -side, back northwards at x = side. */
export function street(side = 1.5): RoadGraph {
  const south = [
    [-side, -600],
    [-side, 600],
  ] as const;
  const north = [
    [side, 600],
    [side, -600],
  ] as const;
  return graphOf([lane(south, 50, [1], { to: 0 }), lane(north, 50, [0], { to: 1 })]);
}

export const open = createCarCollisionGrid([]);
export const wall = (x0: number, x1: number, z0: number, z1: number): CollisionRing => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
export const car = (x: number, z: number, changes: Partial<Box> = {}): Box => ({
  x,
  z,
  heading: 0,
  halfLength: 2,
  halfWidth: 0.9,
  speed: 0,
  ...changes,
});

export function driver(changes: Partial<PoliceWorld> & { graph?: RoadGraph } = {}, seed = 1) {
  const random = createRng(seed);
  return createPoliceDriver({
    graph: street(),
    grid: () => open,
    heightAt: () => 0,
    contains: () => true,
    pick: (count) => random.int(count),
    ...changes,
  });
}

/** The player stands on the southward lane of the street at x = 0 and sees nothing. */
export function view(changes: Partial<PoliceView> = {}): PoliceView {
  return {
    player: { x: -1.5, z: 0, heading: 0, speed: 0 },
    boxes: [],
    people: [],
    canSee: () => false,
    ...changes,
  };
}

export type Driver = ReturnType<typeof driver>;
export function run(
  police: Driver,
  seconds: number,
  seen: PoliceView,
  phase: ChasePhase = "chasing",
) {
  const poses: (PolicePose | undefined)[] = [];
  for (let i = 0; i < steps(seconds); i++) poses.push(police.step(phase, seen));
  return poses;
}
export const there = (poses: readonly (PolicePose | undefined)[]) => poses.filter((pose) => !!pose);
export const last = (poses: readonly (PolicePose | undefined)[]) => {
  const pose = poses.at(-1);
  if (!pose) throw new Error("no police car");
  return pose;
};
export const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);
/** The steps in which the car was put somewhere else: at 90 km/h it drives 0.42 m in a step. */
export const jumps = (poses: readonly PolicePose[]) =>
  poses.flatMap((pose, i) => (distance(pose, poses[i - 1] ?? pose) > 0.6 ? [i] : []));
/** Four walls round a place, 3 m to the sides and 4 m to the front and back. */
export const cage = ({ x, z }: { x: number; z: number }) =>
  createCarCollisionGrid([
    wall(x - 4, x + 4, z - 5, z - 4),
    wall(x - 4, x + 4, z + 4, z + 5),
    wall(x - 4, x - 3, z - 5, z + 5),
    wall(x + 3, x + 4, z - 5, z + 5),
  ]);
