// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-067: the ramps of the shipped map. Every one has free ground around it, and a car that jumps
// from it at 60, 100 or 140 km/h meets nothing before it has rolled out.
import { writeFileSync } from "node:fs";
import { describe, expect, test, vi } from "vitest";
import { createCarCollisionGrid, isBlocked } from "../../../src/car/collision";
import { canBoost, FULL_BOOST, stepBoost } from "../../../src/car/boost";
import type { CarState } from "../../../src/car/physics";
import { createRampCheers, jumpLength } from "../../../src/car/rampCheers";
import { newCarSession, stepCarSession, type CarEvent } from "../../../src/car/session";
import { bicycle } from "../../../src/car/bicycleSpec";
import { bus } from "../../../src/car/busSpec";
import { buggy, redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { CAR_MIX, CAR_SHAPES, POLICE_VARIANT } from "../../../src/cars/carShapes";
import type { CarBox } from "../../../src/cars/collision";
import type { OrientedSite } from "../../../src/street/furniture";
import { parkedBoxes, withParkedCars } from "../../../src/street/parkedCars";
import {
  LANDING,
  leftRamp,
  nearWalk,
  placeRamps,
  rampAt,
  rampObstacle,
  RAMP_WIDTH,
  withRamps,
  type Ramp,
  type RampSites,
} from "../../../src/street/ramps";
import { JUMP, PARKED_AT } from "../../e2e/helpers/roofJump";
import { greyPixels, loadRealWorld } from "../realWorld";
import {
  fastestWay,
  groundBefore,
  QUICK,
  SIZES_BEFORE,
  wayBack,
  WHOLE,
  type Way,
  type WayPoint,
} from "./runUps";

const world = loadRealWorld();
let boxes = 0;
const sites: RampSites = {
  ...world,
  isFree: (...box) => {
    boxes += 1;
    return world.isFree(...box);
  },
  bounds: world.area.bounds,
  contains: world.area.contains,
  nearPath: nearWalk(world.graph.walk),
};
const ramps = placeRamps(sites);
const boxesOnce = boxes;
const groundAt = withRamps(world.groundAt, ramps);
const idle = { throttle: 0, steer: 0, brake: false, handbrake: false };

/** Points of the ramp and its surroundings: metres along and across. */
const around = ({ x, z, heading }: Ramp, along: number, across: number) =>
  [
    x + along * Math.sin(heading) + across * Math.cos(heading),
    z + along * Math.cos(heading) - across * Math.sin(heading),
  ] as const;

describe("the ramps of the shipped map", () => {
  test("8 to 12 stand there, and the search tests few boxes in the grid of the cars", () => {
    expect(ramps.map(({ x, z }) => [x, z]).slice(0, 3)).toEqual([
      [372, -700],
      [-300, 676],
      [596, -636],
    ]);
    expect(ramps.length).toBeGreaterThanOrEqual(8);
    expect(ramps.length).toBeLessThanOrEqual(12);
    expect(boxesOnce).toBeLessThan(3000);
  });

  test("none is on a street or a sidewalk, in water, or within 10 m of anything solid", () => {
    const classes = greyPixels("landclass.png");
    const { xMin, zMin } = world.area.bounds;
    const WATER = 4;
    const wrong: string[] = [];
    for (const ramp of ramps) {
      for (let along = -30; along <= ramp.length + LANDING; along += 1) {
        for (const across of [-RAMP_WIDTH / 2, 0, RAMP_WIDTH / 2]) {
          const [x, z] = around(ramp, along, across);
          const surface = world.surfaceAt(x, z);
          const pixel = Math.floor(z - zMin) * classes.width + Math.floor(x - xMin);
          if (surface !== "other" || classes.data[pixel] === WATER)
            wrong.push(`${surface} at ${x}, ${z}`);
        }
      }
      const [x, z] = around(ramp, ramp.length / 2, 0);
      expect(world.isFree(x, z, ramp.heading, 20, 20)).toBe(true);
    }
    expect(wrong).toEqual([]);
  });

  /** The grid of the cars with these ramps in it; without a list, with all of the map. */
  const gridWith = (stand: readonly Ramp[] = ramps) => {
    const cells = new Map(world.grid.cells);
    for (const ramp of stand) {
      const { ring, passing } = rampObstacle(ramp);
      const own = createCarCollisionGrid([ring], [], 12, "fence", passing);
      for (const [key, items] of own.cells) cells.set(key, [...(cells.get(key) ?? []), ...items]);
    }
    return { ...world.grid, cells };
  };
  /** So many starts within one step of the way: where a step ends at the edge changes the jump. */
  const PHASES = 4;
  type Sizes = Pick<Ramp, "length" | "height">;
  const mean = (values: readonly number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;

  /** The jumps of a vehicle over a ramp of the map, or over the one until 0.38 in its place. */
  function jumps(ramp: Ramp, kmh: number, spec: VehicleSpec, runUp = 25, before?: Sizes) {
    const on = before ? { ...ramp, ...before } : ramp;
    const [grid, ground] = [
      gridWith(before && [on]),
      before ? groundBefore(on, world.groundAt) : groundAt,
    ];
    // Behind a slow jump there is nothing more to see.
    const wayOut = on.length + (kmh < 60 ? 15 : LANDING);
    const runs = Array.from({ length: PHASES }, (_, phase) => {
      const [x, z] = around(on, -runUp - (phase * kmh) / 3.6 / 60 / PHASES, 0);
      const start: CarState = { x, z, heading: on.heading, speed: kmh / 3.6, steerAngle: 0 };
      let session = { ...newCarSession(start), car: start };
      const along = ({ x: px, z: pz }: Pick<CarState, "x" | "z"> = session.car) =>
        (px - on.x) * Math.sin(on.heading) + (pz - on.z) * Math.cos(on.heading);
      /** The landing of the longest jump: a bump of the meadow can throw the car a little too. */
      let land = { top: 0, length: 0, seconds: 0, speed: 0, at: 0 };
      /** Take-offs up to the edge of the ramp, or right behind it. */
      let starts = 0;
      // One that is still in the air there would not land inside the free way.
      for (let step = 0; step < 3600 && along() < wayOut; step++) {
        const next = stepCarSession(session, { ...idle, throttle: 0.4 }, grid, {
          spawn: start,
          spec,
          road: { groundAt: ground, surfaceAt: world.surfaceAt },
          surfaceAt: world.surfaceAt,
        });
        for (const event of next.events) {
          // Only the ground itself may hurt.
          if (event.type === "crash") expect(event.crash.kind).toBe("ground");
          if (event.type === "land" && event.length > land.length)
            land = { ...event, at: along(next.session.car) };
        }
        const leaves = !session.car.flight && next.session.car.flight;
        session = next.session;
        if (leaves && along() < on.length + 2) starts += 1;
        // Nobody drives on after such a landing; what follows is no part of the jump.
        if (land.length > 80) break;
      }
      return { ...land, starts, loss: 100 - session.damage.health };
    });
    const of = (key: keyof (typeof runs)[number]) => runs.map((run) => run[key]);
    return {
      ...{ top: mean(of("top")), length: mean(of("length")), speed: mean(of("speed")) },
      ...{ seconds: mean(of("seconds")), leastTop: Math.min(...of("top")) },
      ...{ leastLength: Math.min(...of("length")), farthest: Math.max(...of("at")) },
      ...{ loss: Math.max(...of("loss")), starts: of("starts") },
    };
  }
  const once = Array.from({ length: PHASES }, () => 1);

  test.each(ramps.map((ramp, index) => [index, ramp] as const))(
    "ramp %i: the jumps are free up to 200 km/h, and 1.7 times as high as before",
    (index, ramp) => {
      const before = SIZES_BEFORE[index % SIZES_BEFORE.length] as Sizes;
      const rows: string[] = [];
      const compare = (kmh: number, spec: VehicleSpec, runUp?: number) => {
        const [was, is] = [before, undefined].map((size) => jumps(ramp, kmh, spec, runUp, size));
        if (!was || !is) throw new Error("two jumps");
        const cell = ({ top, length, speed, loss }: typeof is) =>
          `${top.toFixed(2)} ${length.toFixed(1)} ${speed.toFixed(1)} ${loss}`;
        rows.push(`${index} ${ramp.x} ${ramp.z} ${spec.id} ${kmh} | ${cell(was)} | ${cell(is)}`);
        const name = `${spec.id} ${kmh}`;
        expect(is.leastTop, name).toBeGreaterThan(was.leastTop);
        expect(is.seconds, name).toBeGreaterThan(was.seconds);
        // Nothing throws it up before the edge, and nothing holds it.
        expect(is.starts, name).toEqual(once);
        // It lands before the end of the free way.
        expect(is.farthest, name).toBeLessThan(ramp.length + LANDING);
        return { was, is };
      };
      const slow = compare(60, redHatchback);
      const quick = compare(100, redHatchback);
      const fast = compare(140, redHatchback);
      const top = compare(200, redHatchback);
      // For the tables in the documents: RAMP_TABLE is the start of a file name.
      const table = process.env.RAMP_TABLE;
      const others = [
        compare(100, buggy),
        compare(55, tank),
        compare(80, bus, 40),
        compare(22, bicycle, 40),
      ].map(({ is }) => is);
      if (table) writeFileSync(`${table}${index}.txt`, rows.join("\n"));
      expect(quick.is.top / quick.was.top).toBeGreaterThan(1.7);
      expect(quick.is.leastTop / quick.was.leastTop).toBeGreaterThan(1.7);
      expect(quick.is.length / quick.was.length).toBeGreaterThan(1.25);
      // At 60 km/h it is fun already, and it costs nothing.
      expect(slow.is.leastLength).toBeGreaterThan(20);
      expect(slow.is.loss).toBe(0);
      // From 100 km/h on a landing costs a little; the buggy takes it for nothing.
      expect(quick.is.loss).toBeLessThanOrEqual(10);
      expect(fast.is.loss).toBeLessThanOrEqual(30);
      expect(top.is.loss).toBeLessThan(75);
      expect(others.map(({ loss }) => loss)).toEqual([0, 0, 0, 0]);
      // A vehicle of 12 m gets on it and off it, also when it only creeps.
      const long = { ...redHatchback, length: 12, width: 2.5, wheelBase: 6, rearAxleOffset: 3 };
      expect(jumps(ramp, 50, long, 40).starts).toEqual(once);
      for (const spec of [redHatchback, buggy, tank, bus, long])
        expect(jumps(ramp, 10, spec, 15).starts, `${spec.id} 10`).toEqual(once);
    },
    20_000,
  );

  test("the crowd cheers each jump over each ramp once, louder with a longer jump", () => {
    const cheer = vi.fn<(level: number) => void>();
    const cheers = createRampCheers({ ramps, cheer, calm: () => false, drives: () => true });
    /** Drives over a ramp and rolls out; returns the length of the jump that the rule expected. */
    const drive = (ramp: Ramp, kmh: number, from = -25, across = 0, turn = 0) => {
      const [x, z] = around(ramp, from, across);
      const start: CarState = {
        ...{ x, z, heading: ramp.heading + turn, speed: kmh / 3.6, steerAngle: 0 },
      };
      let session = { ...newCarSession(start), car: start };
      const grid = gridWith();
      let expected = 0;
      let longest = 0;
      for (let step = 0; step < 300; step++) {
        const { car } = session;
        const next = stepCarSession(session, { ...idle, throttle: 0.4 }, grid, {
          ...{ spawn: start, surfaceAt: world.surfaceAt },
          road: { groundAt, surfaceAt: world.surfaceAt },
        });
        session = next.session;
        for (const event of next.events)
          if (event.type === "land") longest = Math.max(longest, event.length);
        if (car.flight || !session.car.flight) continue;
        if (leftRamp(ramps, car, session.car)) expected = jumpLength(session.car);
        cheers.takeOff({ from: car, car: session.car });
      }
      return { expected, longest };
    };
    const levels = () => cheer.mock.calls.splice(0).map(([level]) => level);
    // Beside a ramp, across it and from behind: no crowd.
    for (const ramp of ramps) {
      drive(ramp, 60, -25, RAMP_WIDTH);
      drive(ramp, 60, ramp.length / 2, -25, Math.PI / 2);
      drive(ramp, 60, ramp.length + 25, 0, Math.PI);
    }
    expect(levels()).toEqual([]);
    // One for each ramp, also with the bounces after the landing.
    const slow = ramps.map((ramp, index) => drive(ramp, index % 2 ? 100 : 50));
    const first = levels();
    expect(first).toHaveLength(ramps.length);
    const of = (odd: number) => first.filter((_, index) => index % 2 === odd);
    expect(Math.min(...of(1))).toBeGreaterThan(Math.max(...of(0)) + 0.2);
    // The rule knows the length already at the edge, well enough for the level.
    for (const { expected, longest } of slow) {
      expect(expected / longest).toBeGreaterThan(0.7);
      expect(expected / longest).toBeLessThan(1.3);
    }
    // The same ramps again, also with shorter jumps than before.
    for (const ramp of ramps) drive(ramp, 50);
    expect(levels()).toHaveLength(ramps.length);
  });

  /**
   * REQ-085: for each ramp the fastest way that the whole search found (runUps.ts), where the first of
   * six drives begins its boost (m before the ramp; each next one 10 m earlier), and the speed (km/h)
   * of this way in the search. The search does not prove that no way is faster: these are the fastest
   * ones found. The flights are free up to TOP, so the margin is the difference of the two.
   */
  const RUN_UPS: readonly { way: Way; from: number; found: number }[] = [
    { way: [10, 450, 25, 20, -200, 251], from: 90, found: 149 },
    { way: [-10, 450, 12, 20, -200, 337], from: 60, found: 155 },
    { way: [10, -450, 70, 20, 100, 339], from: 100, found: 155 },
    { way: [0, -450, 12, 20, 0, 131], from: 60, found: 126 },
    { way: [-10, 90, 70, 20, 0, 332], from: 100, found: 138 },
    { way: [-10, -300, 25, 20, 200, 275], from: 10, found: 139 },
    { way: [10, 300, 25, 45, 0, 221], from: 30, found: 137 },
    { way: [10, -450, 3, 45, 60, 363], from: 20, found: 158 },
    { way: [-10, 300, 25, 45, 0, 208], from: 40, found: 135 },
    // On the whole way of 205 m the driver of this test cuts the first bend and hits a tree.
    { way: [10, 300, 3, 20, -60, 165], from: 10, found: 126 },
  ];
  const TOP = 200;

  /**
   * Drives a way from rest with full gas; the boost begins `boostFrom` metres before the ramp.
   * Returns the speed at the ramp, whether the car came over its edge, and what it hit before it had
   * landed. A driver who is too fast for the bend misses the ramp.
   */
  function boosted(ramp: Ramp, way: Way, boostFrom: number, grid = gridWith()) {
    const points = wayBack(ramp, way).reverse();
    const [first] = points as [WayPoint];
    const start: CarState = {
      x: first.x,
      z: first.z,
      heading: first.heading,
      speed: 0,
      steerAngle: 0,
    };
    let session = newCarSession(start);
    let boost = FULL_BOOST;
    let at = 0;
    let entry = 0;
    let over = false;
    for (let step = 0; step < 6000; step++) {
      const { car } = session;
      const off = (index: number) => {
        const point = points[index];
        return point ? Math.hypot(point.x - car.x, point.z - car.z) : Infinity;
      };
      while (off(at + 1) <= off(at)) at += 1;
      const left = points.length - 1 - at;
      // It steers at a point of the way before it; behind the last one it goes straight on.
      const ahead = Math.max(5, car.speed * 0.45);
      const goal = points[Math.min(points.length - 1, at + Math.round(ahead))] as WayPoint;
      const beyond = Math.max(0, Math.round(ahead) - left);
      const last = ramp.heading + (way[0] * Math.PI) / 180;
      const [gx, gz] = [goal.x + beyond * Math.sin(last), goal.z + beyond * Math.cos(last)];
      const angle = Math.atan2(gx - car.x, gz - car.z) - car.heading;
      const curve = (2 * Math.sin(angle)) / ahead;
      const lock = Math.min(redHatchback.maxSteerAngle, (2.6 * 9.5) / car.speed ** 2 + 0.07);
      const steer = Math.max(-1, Math.min(1, (1.6 * 2.6 * curve) / lock));
      const grip = 9.6 * (world.surfaceAt(car.x, car.z) === "carriageway" ? 1 : 0.5);
      const near = points.slice(at, at + 40).map((point) => point.radius);
      const pull = car.speed ** 2 / Math.min(...near) / grip;
      const gas = { ...idle, throttle: pull < 0.8 ? 1 : 0, brake: pull > 0.9, steer };
      boost = stepBoost(boost, left <= boostFrom, canBoost(car, gas, true));
      const next = stepCarSession(session, { ...gas, boost: boost.active }, grid, {
        spawn: start,
        road: { groundAt, surfaceAt: world.surfaceAt },
        surfaceAt: world.surfaceAt,
        contains: world.area.contains,
      });
      session = next.session;
      if (left === 0 && entry === 0) entry = session.car.speed * 3.6;
      if (session.car.flight && rampAt([ramp], car.x, car.z)) over = true;
      for (const event of next.events) {
        if (event.type === "crash" && event.crash.kind !== "ground")
          return { entry, over, hit: `${event.crash.kind} ${left} m before the ramp` };
        if (event.type === "land" && entry > 0 && event.length > 8)
          return { entry, over, hit: undefined, length: event.length };
      }
    }
    return { entry, over, hit: "it never jumped" };
  }

  test.each(ramps.map((ramp, index) => [index, ramp] as const))(
    "ramp %i: six curved run-ups with a full boost go over it, and the car hits nothing (REQ-085)",
    (index, ramp) => {
      const { way, from, found } = RUN_UPS[index] as (typeof RUN_UPS)[number];
      const runs = [0, 10, 20, 30, 40, 50].map((more) => boosted(ramp, way, from + more));
      expect(runs.map(({ over, hit }) => ({ over, hit }))).toEqual(
        runs.map(() => ({ over: true, hit: undefined })),
      );
      const entry = Math.max(...runs.map((run) => run.entry));
      expect(entry).toBeGreaterThan(0.8 * found);
      expect(entry).toBeLessThan(found + 3);
    },
    20_000,
  );

  test("the run-ups notice a wall in the flight behind a ramp", () => {
    const [ramp, { way, from }] = [ramps[4], RUN_UPS[4]] as [Ramp, (typeof RUN_UPS)[number]];
    const wall = [
      [ramp.length + 25, -20],
      [ramp.length + 25, 20],
      [ramp.length + 26, 20],
      [ramp.length + 26, -20],
    ].map(([along = 0, across = 0]) => around(ramp, along, across));
    const grid = gridWith();
    for (const [key, items] of createCarCollisionGrid([wall], [], grid.cellSize).cells)
      grid.cells.set(key, [...(grid.cells.get(key) ?? []), ...items]);
    expect(boosted(ramp, way, from, grid)).toMatchObject({
      over: true,
      hit: expect.stringContaining("building") as string,
    });
  });

  /** What a car hits that crosses the middle of the edge at a speed, before it has landed. */
  function flight(ramp: Ramp, kmh: number, lean: number, grid: ReturnType<typeof gridWith>) {
    const heading = ramp.heading + (lean * Math.PI) / 180;
    const [ex, ez] = around(ramp, ramp.length, 0);
    const [x, z] = [ex - 11 * Math.sin(heading), ez - 11 * Math.cos(heading)];
    const start: CarState = { x, z, heading, speed: kmh / 3.6, steerAngle: 0 };
    let session = { ...newCarSession(start), car: start };
    for (let step = 0; step < 600; step++) {
      const next = stepCarSession(session, idle, grid, {
        spawn: start,
        road: { groundAt, surfaceAt: world.surfaceAt },
        surfaceAt: world.surfaceAt,
      });
      session = next.session;
      for (const event of next.events) {
        if (event.type === "crash" && event.crash.kind !== "ground") return event.crash.kind;
        if (event.type === "land" && event.length > 8) return "nothing";
      }
    }
    return "it never landed";
  }

  test.each(ramps.map((ramp, index) => [index, ramp] as const))(
    "ramp %i: every flight up to the top speed is free, also of a car that crosses it at an angle",
    (index, ramp) => {
      const { found } = RUN_UPS[index] as (typeof RUN_UPS)[number];
      const grid = gridWith();
      for (let kmh = 80; kmh <= TOP; kmh += 5)
        for (const lean of [-10, -5, 0, 5, 10])
          expect([kmh, lean, flight(ramp, kmh, lean, grid)]).toEqual([kmh, lean, "nothing"]);
      expect(TOP - found).toBeGreaterThanOrEqual(15);
    },
    20_000,
  );

  // RAMP_SEARCH=whole runs the search that made the table: about 20 s.
  const whole = process.env.RAMP_SEARCH === "whole";
  test.each(ramps.map((ramp, index) => [index, ramp] as const))(
    "ramp %i: the search finds no faster way than the table",
    (index, ramp) => {
      const { contains } = world.area;
      const { kmh, way } = fastestWay(ramp, { ...world, contains }, whole ? WHOLE : QUICK);
      const { found } = RUN_UPS[index] as (typeof RUN_UPS)[number];
      expect(kmh, JSON.stringify(way)).toBeLessThanOrEqual(found);
      expect(kmh, JSON.stringify(way)).toBeGreaterThan(found - (whole ? 1 : 12));
    },
    60_000,
  );

  test("the ramp stays where it is when any type of car is parked for the jump of the browser test", () => {
    const [ramp] = ramps as [Ramp];
    const [px, pz] = around(ramp, PARKED_AT.along, PARKED_AT.across);
    const here: OrientedSite = [px, pz, Math.PI / 2 - ramp.heading];
    const grid = withParkedCars(
      world.grid,
      CAR_MIX.map(() => here),
    );
    const isFree = (x: number, z: number, heading: number, length: number, width: number) =>
      !isBlocked(
        grid,
        { x, z, heading, speed: 0, steerAngle: 0 },
        { length, width, crushes: false },
      );
    expect(placeRamps({ ...sites, isFree })[0]).toEqual(ramp);
  });

  // The browser test stunts.spec.ts plays this jump with the one type that stands there.
  test.each(
    CAR_SHAPES.slice(0, POLICE_VARIANT).map(({ name }, variant) => [name, variant] as const),
  )(
    "the jump of the browser test onto a parked %s is one hit from above, with damage",
    (_, variant) => {
      const [ramp] = ramps as [Ramp];
      const row = CAR_MIX.indexOf(variant);
      const [px, pz] = around(ramp, PARKED_AT.along, PARKED_AT.across);
      // The rows before it stand far away.
      const sites = Array.from({ length: row + 1 }, (_, i): OrientedSite => [
        px + 9000 * (row - i),
        pz,
        Math.PI / 2 - ramp.heading,
      ]);
      const box = parkedBoxes(sites)[row] as CarBox;
      const [x, z] = around(ramp, JUMP.along, JUMP.across);
      const heading = ramp.heading + JUMP.turn;
      const start: CarState = { x, z, heading, speed: JUMP.kmh / 3.6, steerAngle: 0 };
      const grid = withParkedCars(gridWith(), sites);
      const events: CarEvent[] = [];
      let session = { ...newCarSession(start), car: start };
      // A car that hits the side of the ramp stands there and never lands.
      for (let step = 0; step < 600 && !events.some(({ type }) => type === "land"); step++) {
        const next = stepCarSession(session, idle, grid, {
          spawn: start,
          road: { groundAt, surfaceAt: world.surfaceAt },
          surfaceAt: world.surfaceAt,
          roofs: () => [{ ...box, kind: "parked", id: row }],
        });
        session = next.session;
        events.push(...next.events);
      }
      expect(events).toMatchObject([
        { type: "roof", roof: { kind: "parked", id: row } },
        { type: "crash", crash: { kind: "car" } },
        { type: "land" },
      ]);
      const loss = 100 - session.damage.health;
      expect(loss).toBeGreaterThan(0);
      expect(loss).toBeLessThanOrEqual(5);
    },
  );
});
