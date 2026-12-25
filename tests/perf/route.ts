// SPDX-License-Identifier: GPL-3.0-or-later
// The way of the drives in the scene benchmark (REQ-073): pure functions, unit-tested.
import type { RoadGraph } from "../../src/npc/graph.ts";
import type { BenchScene } from "./scenes.ts";

export interface Spot {
  readonly x: number;
  readonly z: number;
}
export interface DrivePose extends Spot {
  readonly heading: number;
  /** m/s */
  readonly speed: number;
}

const FRAMES_PER_SECOND = 60;
/** The red car at the start (manifest.json). */
const START: Spot = { x: -83.16, z: -88.89 };
const gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

export function pathLength(path: readonly Spot[]): number {
  return path.reduce((sum, spot, i) => sum + gap(spot, path[i - 1] ?? spot), 0);
}

/** The first `metres` of a path. */
function cut(path: readonly Spot[], metres: number): Spot[] {
  const result = path.slice(0, 1);
  let left = metres;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]] as [Spot, Spot];
    const span = gap(a, b);
    if (span >= left) {
      const t = left / span;
      return [...result, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }];
    }
    left -= span;
    result.push(b);
  }
  return result;
}

/**
 * The first `metres` of the shortest way from the lane nearest to `from` to the lane that is the
 * farthest away on the road. A shortest way never comes back, so each metre of it is new.
 */
export function farRoute({ lanes }: RoadGraph, from: Spot, metres: number): Spot[] {
  const at = (lane: number, point: number): Spot => ({
    x: lanes[lane]?.xs.at(point) as number,
    z: lanes[lane]?.zs.at(point) as number,
  });
  let start = 0;
  lanes.forEach(({ junction }, i) => {
    if (!junction && gap(at(i, 0), from) < gap(at(start, 0), from)) start = i;
  });
  const reached = new Map([[start, 0]]);
  const before = new Map<number, number>();
  const open = new Set([start]);
  while (open.size > 0) {
    const lane = [...open].reduce((a, b) =>
      (reached.get(b) as number) < (reached.get(a) as number) ? b : a,
    );
    open.delete(lane);
    const { length, next } = lanes[lane] as RoadGraph["lanes"][number];
    const end = (reached.get(lane) as number) + length;
    for (const follower of next) {
      if (end >= (reached.get(follower) ?? Infinity)) continue;
      reached.set(follower, end);
      before.set(follower, lane);
      open.add(follower);
    }
  }
  const [last, distance] = [...reached].reduce((a, b) => (b[1] > a[1] ? b : a));
  if (distance < metres) throw new Error(`No way of ${metres} m from here: ${distance} m`);
  const way = [last];
  for (let lane = before.get(last); lane !== undefined; lane = before.get(lane)) way.unshift(lane);
  const path = way.flatMap((lane) =>
    Array.from(lanes[lane]?.xs ?? [], (_, point) => at(lane, point)),
  );
  return cut(path, metres);
}

/** One pose per frame along the path at a constant speed (m/s); it stays at the end. */
export function posesAlong(path: readonly Spot[], speed: number, frames: number): DrivePose[] {
  const spots = path.filter((spot, i) => i === 0 || gap(spot, path[i - 1] as Spot) > 1e-6);
  const poses: DrivePose[] = [];
  let k = 0;
  let passed = 0;
  for (let frame = 0; frame < frames; frame++) {
    const way = (frame * speed) / FRAMES_PER_SECOND - passed;
    let along = way;
    let [a, b] = [spots[k], spots[k + 1]] as [Spot, Spot];
    while (along >= gap(a, b) && k + 2 < spots.length) {
      along -= gap(a, b);
      passed += gap(a, b);
      k++;
      [a, b] = [spots[k], spots[k + 1]] as [Spot, Spot];
    }
    const t = Math.min(1, along / gap(a, b));
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    poses.push({ x, z, heading: Math.atan2(b.x - a.x, b.z - a.z), speed });
  }
  return poses;
}

/** The poses of the car in a scene that drives; none in the others. */
export function scenePoses(
  graph: RoadGraph,
  { drive, frames }: Pick<BenchScene, "drive" | "frames">,
): DrivePose[] {
  if (!drive) return [];
  const speed = drive.kmh / 3.6;
  const metres = Math.ceil((speed * frames) / FRAMES_PER_SECOND) + 5;
  return posesAlong(farRoute(graph, START, metres), speed, frames);
}
