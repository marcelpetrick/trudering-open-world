// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-099: the tracks on the shipped map: free gates, a way from gate to gate, and a ramp in the field.
import { beforeAll, describe, expect, it } from "vitest";
import {
  createCarCollisionGrid,
  isBlocked,
  type CarCollisionGrid,
} from "../../../src/car/collision";
import { bus } from "../../../src/car/busSpec";
import { newCarSession } from "../../../src/car/session";
import { redHatchback, VEHICLES, type VehicleSpec } from "../../../src/car/spec";
import { startPose } from "../../../src/race/open";
import { COUNTDOWN, createRun } from "../../../src/race/run";
import { TRACKS, type Gate, type Track } from "../../../src/race/tracks";
import {
  RAMP_WIDTH,
  nearWalk,
  placeRamps,
  rampObstacle,
  withRamps,
  type Ramp,
} from "../../../src/street/ramps";
import { greyPixels, loadRealWorld } from "../realWorld";
import { closedLine, driveRound, type Spot } from "./driver";
import { WAYS } from "./ways";

/** The widest vehicle that a track must let through (m). */
const WIDEST = 3.7;
/** The class of water in landclass.png. */
const WATER = 4;

let world: ReturnType<typeof loadRealWorld>;
let ramps: readonly Ramp[];
let isDry: (x: number, z: number) => boolean;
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
  const { xMin, zMin } = area.bounds;
  isDry = (x, z) => land.data[Math.floor(z - zMin) * land.width + Math.floor(x - xMin)] !== WATER;
}, 120_000);

const wayOf = ({ id }: Track) =>
  closedLine(
    WAYS[id].map(([x, z]) => ({ x, z })),
    1,
  );
/** The way at a point of a line with one point each metre. */
function heading(line: readonly Spot[], index: number) {
  const at = (k: number) => line[(k + line.length) % line.length] as Spot;
  const [from, to] = [at(index - 2), at(index + 2)];
  return Math.atan2(to.x - from.x, to.z - from.z);
}
/** The nearest point of a ramp to a place, seen from above, and how far it is. */
function offRamp({ x, z, heading: turn, length }: Ramp, place: Spot) {
  const [dx, dz] = [place.x - x, place.z - z];
  const along = dx * Math.sin(turn) + dz * Math.cos(turn);
  const across = Math.abs(dx * Math.cos(turn) - dz * Math.sin(turn));
  return Math.hypot(Math.max(0, -along, along - length), Math.max(0, across - RAMP_WIDTH / 2));
}

describe.each(TRACKS.map((track) => [track.id, track] as const))("the %s track", (_id, track) => {
  it("has gates on dry, free ground", () => {
    for (const { x, z, heading: turn } of track.gates) {
      expect(world.isFree(x, z, turn, 4, WIDEST), `the gate at ${x}, ${z}`).toBe(true);
      for (const side of [-1, 1]) {
        const off = (side * track.width) / 2;
        const [px, pz] = [x + off * Math.cos(turn), z - off * Math.sin(turn)];
        expect(world.isFree(px, pz, turn, 0.4, 0.4), `the post at ${px}, ${pz}`).toBe(true);
        expect([world.area.contains(px, pz), isDry(px, pz)]).toEqual([true, true]);
        for (const ramp of ramps) expect(offRamp(ramp, { x: px, z: pz })).toBeGreaterThan(1);
      }
    }
  });

  it("has a free way of the widest vehicle from gate to gate, and it counts as a round", () => {
    const line = wayOf(track);
    const blocked = line.filter(
      ({ x, z }, index) =>
        !world.isFree(x, z, heading(line, index), 4, WIDEST) ||
        !isDry(x, z) ||
        !world.area.contains(x, z) ||
        ramps.some((ramp) => offRamp(ramp, { x, z }) < WIDEST / 2),
    );
    expect(blocked).toEqual([]);
    const run = createRun(track);
    run.step(COUNTDOWN, { x: 0, z: 0 }, { x: 0, z: 0 });
    const events = [...line, ...line.slice(0, 3)].flatMap((from, index) =>
      run.step(1, from, line[(index + 1) % line.length] as Spot),
    );
    expect(
      events.map((event) => ("gate" in event ? `${event.kind} ${event.gate}` : event.kind)),
    ).toEqual([...track.gates.slice(1).map((_, index) => `gate ${index + 1}`), "finish"]);
  });

  it("has room for the longest vehicle behind the start line", () => {
    const { x, z, heading: turn } = track.gates[0] as Gate;
    const back = bus.length / 2 + 1.5;
    const middle = [x - back * Math.sin(turn), z - back * Math.cos(turn)] as const;
    expect(world.isFree(...middle, turn, bus.length + 1, WIDEST)).toBe(true);
  });
});

/** The walls and trees of the map with the ramps, as the game has them. */
function gridWithRamps() {
  const cells = new Map(world.grid.cells);
  for (const ramp of ramps) {
    const { ring, passing } = rampObstacle(ramp);
    const own = createCarCollisionGrid([ring], [], world.grid.cellSize, "fence", passing);
    for (const [key, more] of own.cells) cells.set(key, [...(cells.get(key) ?? []), ...more]);
  }
  return { ...world.grid, cells };
}

it.each(VEHICLES.map((spec) => [spec.id, spec] as const))(
  "has a free place at each start line for the vehicle %s",
  (_id, spec) => {
    const grid = gridWithRamps();
    const blocked = TRACKS.filter((track) =>
      isBlocked(grid, newCarSession(startPose(track, spec)).car, spec),
    );
    expect(blocked.map(({ id }) => id)).toEqual([]);
  },
);

it("has at least three tracks, and no place belongs to two starts", () => {
  expect(TRACKS.length).toBeGreaterThanOrEqual(3);
  const starts = TRACKS.map(({ gates }) => gates[0] as Gate);
  for (const one of starts)
    for (const other of starts)
      if (one !== other) expect(Math.hypot(one.x - other.x, one.z - other.z)).toBeGreaterThan(60);
});

it("leads the field track past a wooden ramp", () => {
  const field = TRACKS.find(({ id }) => id === "field") as Track;
  const near = ramps.filter((ramp) => wayOf(field).some((place) => offRamp(ramp, place) < 10));
  expect(near.length).toBeGreaterThanOrEqual(1);
});

/** A careful driver on a track from its start pose: the time of the round (s) and the hits. */
function drive(track: Track, spec: VehicleSpec, grid: CarCollisionGrid = gridWithRamps()) {
  const start = startPose(track, spec);
  const run = createRun(track);
  run.step(COUNTDOWN, start, start);
  const { hits } = driveRound(
    {
      grid,
      groundAt: withRamps(world.groundAt, ramps),
      surfaceAt: world.surfaceAt,
      contains: world.area.contains,
    },
    wayOf(track),
    start,
    spec,
    (from, to) => run.step(1, from, to).some(({ kind }) => kind === "finish"),
  );
  return { done: run.done, seconds: run.seconds, hits };
}

it("takes a careful driver of the red car 60 to 90 s round the short track", () => {
  const { seconds, hits } = drive(TRACKS[0] as Track, redHatchback);
  expect(hits).toEqual([]);
  expect(seconds).toBeGreaterThan(60);
  expect(seconds).toBeLessThan(90);
}, 60_000);

/** A thing without a kind and without triangles is a tree. The tank fells it, this grid cannot. */
function withoutTrees(grid: CarCollisionGrid): CarCollisionGrid {
  type Thing = NonNullable<ReturnType<typeof grid.cells.get>>[number];
  const isTree = (thing: Thing) => (thing.kind ?? "tree") === "tree" && !("triangles" in thing);
  const cells = [...grid.cells].map(
    ([key, things]) => [key, things.filter((thing) => !isTree(thing))] as const,
  );
  return { ...grid, cells: new Map(cells) };
}

it.each(VEHICLES.map((spec) => [spec.id, spec] as const))(
  "lets the vehicle %s drive a full round of every track without a scratch",
  (_id, spec) => {
    const grid = spec.tracks ? withoutTrees(gridWithRamps()) : gridWithRamps();
    for (const track of TRACKS) {
      const { done, hits } = drive(track, spec, grid);
      // The tank rolls over a fence.
      const real = spec.tracks ? hits.filter((hit) => !hit.startsWith("fence")) : hits;
      expect([track.id, done, real]).toEqual([track.id, true, []]);
    }
  },
  120_000,
);
