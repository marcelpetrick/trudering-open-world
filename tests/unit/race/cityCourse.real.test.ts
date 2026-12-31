// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104, REQ-105: the course of the city race on the shipped map: arches that are wider than their
// street, with nothing in the way, two ways between one pair of gates, room for two cars side by side,
// and free ground for the tank's garage.
import { beforeAll, describe, expect, it } from "vitest";
import { redHatchback, tank } from "../../../src/car/spec";
import { nearWalk, placeRamps, type Ramp } from "../../../src/street/ramps";
import {
  CITY_COURSE,
  gridOf,
  type CourseGate,
  type Pose,
} from "../../../src/modes/cityRace/course";
import { crossing } from "../../../src/modes/cityRace/crossing";
import { GARAGE } from "../../../src/modes/cityRace/garagePlace";
import { TRACKS } from "../../../src/race/tracks";
import { treeVariants } from "../../../src/trees/variants";
import { greyPixels, loadRealWorld } from "../realWorld";
import { closedLine, driveRound, type Spot } from "./driver";

const { gates: GATES } = CITY_COURSE;

/** The two ways lead from gate 3 to gate 4. */
const FORK = 3;
type Way = readonly (readonly [x: number, z: number])[];
const WAY: Readonly<Record<"before" | "tight" | "straight" | "after", Way>> = {
  before: [
    [41.7, -467.2],
    [-8.4, -392.7],
    [-25.4, -364.8],
    [-51, -320.8],
    [-110.6, -224.7],
    [-151.2, -157.3],
    [-152, -154.4],
    [-151.1, -151.6],
    [-149.8, -150.1],
    [-125.3, -131.1],
    [-123.5, -130.6],
    [-82.5, -100.2],
    [-81.9, -99.6],
    [-81.6, -97.6],
    [-80, -96.1],
    [-77.4, -94.7],
    [-74.4, -94.8],
    [-72.6, -95.8],
    [-28.2, -130.3],
    [11, -162.1],
    [47.3, -192],
    [53.2, -198.7],
  ],
  tight: [
    [53.9, -199.5],
    [82.8, -232.4],
    [83.9, -235.1],
    [83, -238],
    [81.8, -239.2],
    [15.1, -281.5],
    [-45.8, -319.6],
    [-46.9, -321.2],
    [-46.6, -323],
    [-23.1, -363.4],
    [-13.3, -378.7],
    [-11.4, -382.6],
    [-11.3, -384.5],
    [-11.9, -386.4],
    [-13.8, -388.8],
    [-29.5, -398.7],
  ],
  straight: [
    [53.9, -199.5],
    [83.4, -233.2],
    [94.2, -244.1],
    [122.5, -276.8],
    [137.8, -287.4],
    [138.4, -288.2],
    [138.9, -290.1],
    [138.7, -292.1],
    [137.8, -293.9],
    [136.3, -295.3],
    [112.5, -309.8],
    [38.2, -356.6],
    [37.4, -359],
    [-5.4, -385.8],
    [-15, -389.8],
    [-29.5, -398.7],
  ],
  after: [
    [-30.4, -399.2],
    [-63.2, -420.2],
    [-141.5, -468.8],
    [-142.7, -470.3],
    [-143, -471.3],
    [-142.7, -472.7],
    [-140, -476.9],
    [-109.3, -523.7],
    [-78.3, -569.6],
    [-77.4, -570],
    [-75.8, -569.6],
    [51.2, -485.6],
    [52.3, -484],
    [51.8, -482.1],
  ],
};
const lap = (fork: "tight" | "straight") =>
  closedLine(
    [...WAY.before, ...WAY[fork], ...WAY.after].map(([x, z]) => ({ x, z })),
    1,
  );

const place = ({ x, z, heading }: Pose, along: number, across: number): Spot => ({
  x: x + along * Math.sin(heading) + across * Math.cos(heading),
  z: z + along * Math.cos(heading) - across * Math.sin(heading),
});
let world: ReturnType<typeof loadRealWorld>;
let ramps: readonly Ramp[];
let classAt: (spot: Spot) => number;
beforeAll(() => {
  world = loadRealWorld();
  const { area, graph } = world;
  ramps = placeRamps({
    ...world,
    bounds: area.bounds,
    contains: area.contains,
    nearPath: nearWalk(graph.walk),
  });
  const land = greyPixels("landclass.png");
  classAt = ({ x, z }) =>
    land.data[
      Math.floor(z - area.bounds.zMin) * land.width + Math.floor(x - area.bounds.xMin)
    ] as number;
}, 120_000);

const start = GATES[0] as CourseGate;
const GRID = gridOf(CITY_COURSE, redHatchback.length);

describe("the arches", () => {
  const arches = GATES.map((gate, index) => [index, gate] as const);
  /** The wide side of a post, and the room that stays free round it (m). */
  const POST = 0.5;
  const ROOM = 1;

  it.each(arches)(
    "has its posts well outside the carriageway, on free ground, at arch %i",
    (_index, gate) => {
      const surface = (across: number) => {
        const { x, z } = place(gate, 0, across);
        return world.surfaceAt(x, z);
      };
      const steps = Array.from({ length: 601 }, (_, index) => (index - 300) / 20);
      const road = steps.filter((across) => surface(across) === "carriageway");
      const [left, right] = [road[0], road.at(-1)] as [number, number];
      // One carriageway only, as wide as the table says, with the arch over the middle of it.
      expect(road.length).toBe(Math.round((right - left) * 20) + 1);
      expect(Math.abs(right - left - gate.road)).toBeLessThanOrEqual(0.15);
      expect(Math.abs(left + right) / 2).toBeLessThanOrEqual(0.15);
      expect(gate.width / 2 - Math.max(-left, right)).toBeGreaterThan(1.5);
      expect(gate.width).toBeGreaterThanOrEqual(1.5 * gate.road);
      for (const side of [-1, 1]) {
        const post = place(gate, 0, (side * (gate.width + POST)) / 2);
        const room = POST + 2 * ROOM;
        expect(world.isFree(post.x, post.z, gate.heading, room, room)).toBe(true);
      }
    },
  );

  it.each(arches)(
    "has nothing between its posts, nor 6 m before and behind them, at arch %i",
    (_index, gate) => {
      expect(world.isFree(gate.x, gate.z, gate.heading, 12, gate.width)).toBe(true);
    },
  );

  it.each(arches)(
    "has no crown of a tree in its posts and its banner, at arch %i",
    (_index, gate) => {
      const [sin, cos] = [Math.sin(gate.heading), Math.cos(gate.heading)];
      const near = world.trees.filter(({ x, z, height, variant = 0 }) => {
        const tree = treeVariants[variant] as (typeof treeVariants)[number];
        // A tree is drawn up to 12 % wider than its kind (src/trees/instances.ts).
        const crown = 1.12 * height * (tree.form === "cone" ? tree.radius : tree.crown.radius);
        const [dx, dz] = [x - gate.x, z - gate.z];
        const beside = Math.max(Math.abs(dx * cos - dz * sin) - gate.width / 2 - POST, 0);
        return Math.hypot(dx * sin + dz * cos, beside) < crown;
      });
      expect(near).toEqual([]);
    },
  );

  it("stands apart from the starts of the other races and from the ramps", () => {
    for (const { gates } of TRACKS)
      expect(
        Math.hypot((gates[0] as Pose).x - start.x, (gates[0] as Pose).z - start.z),
      ).toBeGreaterThan(60);
    for (const spot of [...lap("tight"), ...lap("straight")])
      for (const ramp of ramps)
        expect(Math.hypot(ramp.x - spot.x, ramp.z - spot.z)).toBeGreaterThan(20);
  });
});

it("has room for two cars side by side behind the start", () => {
  const [red, blue] = GRID as [Pose, Pose];
  expect(Math.hypot(red.x - blue.x, red.z - blue.z) - redHatchback.width).toBeGreaterThan(1);
  for (const { x, z, heading } of GRID) {
    expect(world.isFree(x, z, heading, redHatchback.length + 1, redHatchback.width + 0.6)).toBe(
      true,
    );
    for (const [along, across] of [
      [2.05, 0.9],
      [2.05, -0.9],
      [-2.05, 0.9],
      [-2.05, -0.9],
    ] as const) {
      const wheel = place({ x, z, heading }, along, across);
      expect(world.surfaceAt(wheel.x, wheel.z)).toBe("carriageway");
    }
  }
});

function drive(fork: "tight" | "straight", from: Pose) {
  const order = [...GATES.slice(1), start];
  const times: number[] = [];
  let steps = 0;
  const { seconds, hits } = driveRound(
    { ...world, contains: world.area.contains },
    lap(fork),
    from,
    redHatchback,
    (a, b) => {
      steps += 1;
      if (crossing(order[times.length] as CourseGate, a, b) !== undefined) times.push(steps / 60);
      return times.length === order.length;
    },
  );
  return { seconds, hits, between: (times[FORK] as number) - (times[FORK - 1] as number), times };
}

it("lets a careful driver go both ways from both places without a hit, in nearly the same time", () => {
  const runs = (["tight", "straight"] as const).flatMap((fork) =>
    GRID.map((from) => ({ fork, metres: lap(fork).length, ...drive(fork, from) })),
  );
  for (const { seconds, hits, metres } of runs.map((r, i) => ({
    ...r,
    metres: lap(i < 2 ? "tight" : "straight").length,
  }))) {
    expect(hits).toEqual([]);
    expect(seconds).toBeLessThan(110);
    expect(metres).toBeGreaterThan(1200);
    expect(metres).toBeLessThan(1800);
  }
  const length = (way: Way) =>
    way
      .slice(1)
      .reduce(
        (sum, [x, z], i) =>
          sum + Math.hypot(x - (way[i] as Way[number])[0], z - (way[i] as Way[number])[1]),
        0,
      );
  expect(length(WAY.straight) - length(WAY.tight)).toBeGreaterThan(20);
  const [tight, , straight] = runs;
  expect(
    Math.abs((tight as { between: number }).between - (straight as { between: number }).between),
  ).toBeLessThan(3);
}, 120_000);

it("has free, level ground for the garage and a way on to the street for the tank", () => {
  const ground: Spot[] = [];
  for (
    let along = -GARAGE.length / 2 - 1;
    along <= GARAGE.length / 2 + GARAGE.forecourt;
    along += 0.5
  )
    for (let across = -GARAGE.width / 2 - 0.8; across <= GARAGE.width / 2 + 0.8; across += 0.5)
      ground.push(place(GARAGE, along, across));
  expect(new Set(ground.map(({ x, z }) => world.surfaceAt(x, z)))).toEqual(new Set(["other"]));
  // No mapped water, wood, park, garden or paved place.
  expect(new Set(ground.map(classAt))).toEqual(new Set([0]));
  const heights = ground.map(({ x, z }) => world.groundAt(x, z));
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.4);
  const paths = nearWalk(world.graph.walk);
  expect(paths(GARAGE.x, GARAGE.z, 7)).toBe(false);
  for (let along = -5; along <= GARAGE.length / 2 + GARAGE.forecourt; along += 2.5)
    for (const across of [-2.4, 0, 2.4]) {
      const { x, z } = place(GARAGE, along, across);
      expect(world.isFree(x, z, GARAGE.heading, 2.6, 2.8), `the ground at ${x}, ${z}`).toBe(true);
    }
  // The tank rolls out and reaches the street.
  let road = 0;
  for (let along = 0; along < 45 && road === 0; along += 0.5) {
    const { x, z } = place(GARAGE, along, 0);
    expect(
      world.isFree(x, z, GARAGE.heading, tank.length, tank.width + 0.4),
      `the tank at ${along}`,
    ).toBe(true);
    if (world.surfaceAt(x, z) === "carriageway") road = along;
  }
  expect(road).toBeGreaterThan(GARAGE.length / 2 + tank.length);
  expect(road).toBeLessThan(35);
  const near = [...lap("tight"), ...lap("straight")].map(({ x, z }) =>
    Math.hypot(x - GARAGE.x, z - GARAGE.z),
  );
  expect(Math.min(...near)).toBeLessThan(40);
});
