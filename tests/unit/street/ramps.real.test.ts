// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-067: the ramps of the shipped map. Every one has free ground around it, and a car that jumps
// from it at 60, 100 or 140 km/h meets nothing before it has rolled out.
import { writeFileSync } from "node:fs";
import { describe, expect, test, vi } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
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
  leftRamp,
  nearWalk,
  placeRamps,
  rampAt,
  rampObstacle,
  RAMP_WIDTH,
  withRamps,
  type Ramp,
} from "../../../src/street/ramps";
import { JUMP, PARKED_AT } from "../../e2e/helpers/roofJump";
import { greyPixels, loadRealWorld } from "../realWorld";
import { fastestWay, QUICK, wayBack, WHOLE, type Way, type WayPoint } from "./runUps";

const world = loadRealWorld();
let boxes = 0;
const ramps = placeRamps({
  ...world,
  isFree: (...box) => {
    boxes += 1;
    return world.isFree(...box);
  },
  bounds: world.area.bounds,
  contains: world.area.contains,
  nearPath: nearWalk(world.graph.walk),
});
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
      [240, -344],
      [-168, 568],
      [408, -680],
    ]);
    expect(ramps.length).toBeGreaterThanOrEqual(8);
    expect(ramps.length).toBeLessThanOrEqual(12);
    expect(boxes).toBeLessThan(3000);
  });

  test("none is on a street or a sidewalk, in water, or within 10 m of anything solid", () => {
    const classes = greyPixels("landclass.png");
    const { xMin, zMin } = world.area.bounds;
    const WATER = 4;
    const wrong: string[] = [];
    for (const ramp of ramps) {
      for (let along = -30; along <= ramp.length + 60; along += 1) {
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

  /** The grid of the cars with one ramp in it. */
  const gridWith = (ramp: Ramp) => {
    const { ring, passing } = rampObstacle(ramp);
    const own = createCarCollisionGrid([ring], [], 12, "fence", passing);
    const cells = new Map(world.grid.cells);
    for (const [key, items] of own.cells) cells.set(key, [...(cells.get(key) ?? []), ...items]);
    return { ...world.grid, cells };
  };
  /** The heights of the ramps until 0.30, by their length. */
  const OLD = new Map([
    [5, 0.6],
    [6, 0.75],
    [7, 0.9],
  ]);

  test.each(ramps.map((ramp, index) => [index, ramp] as const))(
    "ramp %i: the jumps are free at 60, 100 and 140 km/h, and higher and longer than before",
    (index, ramp) => {
      const { x: lowX, z: lowZ, heading, length } = ramp;
      const old: Ramp = { x: lowX, z: lowZ, heading, length, height: OLD.get(length) ?? NaN };
      const rows: string[] = [];
      const jump = (kmh: number, spec: VehicleSpec, on = ramp, rollsOut = 85, runUp = 25) => {
        const grid = gridWith(on);
        const ground = on === ramp ? groundAt : withRamps(world.groundAt, [on]);
        const [x, z] = around(on, -runUp, 0);
        const start: CarState = { x, z, heading, speed: kmh / 3.6, steerAngle: 0 };
        let session = { ...newCarSession(start), car: start };
        const lands = [];
        /** Take-offs up to the edge of the ramp, or right behind it. */
        let starts = 0;
        const far = () => Math.hypot(session.car.x - x, session.car.z - z);
        while (far() < runUp + length + rollsOut) {
          const next = stepCarSession(session, { ...idle, throttle: 0.4 }, grid, {
            spawn: start,
            spec,
            road: { groundAt: ground, surfaceAt: world.surfaceAt },
            surfaceAt: world.surfaceAt,
          });
          for (const event of next.events) {
            // Only the ground itself may hurt.
            if (event.type === "crash") expect(event.crash.kind).toBe("ground");
            if (event.type === "land") lands.push(event);
          }
          const leaves = !session.car.flight && next.session.car.flight;
          session = next.session;
          if (leaves && far() < runUp + length + 2) starts += 1;
        }
        // A bump of the meadow can throw the car a little too; the ramp makes the longest jump.
        const [first] = lands.sort((a, b) => b.length - a.length);
        const loss = 100 - session.damage.health;
        if (on === ramp && rows.length < 5)
          rows.push(
            [
              index,
              ramp.x,
              ramp.z,
              Math.round((ramp.heading * 180) / Math.PI),
              ramp.height,
              spec.id,
              kmh,
              first?.top.toFixed(2),
              first?.length.toFixed(1),
              first?.seconds.toFixed(2),
              first?.speed.toFixed(1),
              lands.length,
              loss,
            ].join(" "),
          );
        return { first, loss, starts };
      };
      const slow = jump(60, redHatchback);
      const quick = jump(100, redHatchback);
      const fast = jump(140, redHatchback);
      expect(slow.first?.length).toBeGreaterThan(8);
      expect(quick.first?.length).toBeGreaterThan((slow.first?.length ?? 99) + 5);
      expect(fast.first?.length).toBeGreaterThan((quick.first?.length ?? 99) + 5);
      expect(fast.first?.length).toBeLessThan(80);
      // Up to 100 km/h a jump costs nothing; only the fastest ones do.
      expect(slow.loss).toBe(0);
      expect(quick.loss).toBe(0);
      expect(fast.loss).toBeLessThan(15);
      expect(jump(100, buggy).loss).toBe(0);
      expect(jump(55, tank).first?.length ?? 0).toBeLessThan(slow.first?.length ?? 0);
      // The same vehicle, way and speed on the ramp as it was: a lower and a shorter jump.
      for (const [kmh, spec] of [
        [60, redHatchback],
        [100, redHatchback],
        [140, redHatchback],
        [100, buggy],
        [55, tank],
      ] as const) {
        const [before, after] = [jump(kmh, spec, old).first, jump(kmh, spec).first];
        expect(after?.top, `${spec.id} ${kmh}`).toBeGreaterThan(before?.top ?? NaN);
        expect(after?.seconds, `${spec.id} ${kmh}`).toBeGreaterThan(before?.seconds ?? NaN);
        // Nothing throws it up before the edge.
        expect(jump(kmh, spec).starts, `${spec.id} ${kmh}`).toBe(1);
      }
      const [was, is] = [old, ramp].map(
        (on) => jump(120, redHatchback, on, 85, 40).first?.top ?? NaN,
      );
      if (index === 3) {
        // The one exception: the hole before this ramp threw the car up before it. The earth fills it.
        expect([was, is].map((top) => top?.toFixed(2))).toEqual(["3.83", "3.69"]);
      } else {
        expect(is).toBeGreaterThan(was ?? NaN);
      }
      // REQ-090, REQ-093: the ramps are as they were, and the bus and the bicycle come over them.
      for (const [kmh, spec] of [
        [80, bus],
        [22, bicycle],
      ] as const) {
        const { starts, loss, first } = jump(kmh, spec, ramp, 40);
        expect([starts, loss], spec.id).toEqual([1, 0]);
        // The bus jumps 14 to 17 m, the bicycle 3 m.
        expect(first?.length, spec.id).toBeGreaterThan(spec === bus ? 14 : 2.5);
        expect(first?.length, spec.id).toBeLessThan(spec === bus ? 18 : 3.5);
      }
      // A vehicle of 12 m gets on it and off it.
      const long = { ...redHatchback, length: 12, width: 2.5, wheelBase: 6, rearAxleOffset: 3 };
      expect(jump(50, long, ramp, 40).starts).toBe(1);
      // For the tables in the documents: RAMP_TABLE is the start of a file name.
      const table = process.env.RAMP_TABLE;
      if (table) writeFileSync(`${table}${index}.txt`, rows.join("\n"));
    },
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
      const grid = gridWith(ramp);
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
   * six drives begins its boost (m before the ramp; each next one 10 m earlier), the speed (km/h) of
   * this way in the search, and the lowest speed at which a flight hits something, up to 10 degrees
   * off the way of the ramp. The difference of the two speeds is the margin. The search does not
   * prove that no way is faster: these are the fastest ones found.
   */
  const RUN_UPS: readonly { way: Way; from: number; found: number; hits?: number }[] = [
    { way: [-10, -120, 12, 20, -60, 73], from: 10, found: 91, hits: 140 },
    { way: [0, -300, 25, 45, 0, 212], from: 30, found: 137, hits: 180 },
    { way: [10, 0, 0, 0, 0, 222], from: 120, found: 144 },
    // The whole way of 499 m begins on a bank that is too steep to start on.
    { way: [10, 450, 3, 20, 0, 300], from: 30, found: 162 },
    { way: [-10, 160, 70, 20, 0, 105], from: 50, found: 121, hits: 165 },
    { way: [-10, -300, 70, 45, 0, 284], from: 60, found: 147, hits: 165 },
    { way: [10, -220, 70, 20, 0, 121], from: 60, found: 126 },
    { way: [-10, -450, 3, 20, 0, 409], from: 10, found: 161 },
    { way: [10, -450, 40, 20, -100, 330], from: 90, found: 153 },
    { way: [-10, -450, 25, 45, 0, 250], from: 50, found: 147 },
  ];
  const TOP = 200;

  /**
   * Drives a way from rest with full gas; the boost begins `boostFrom` metres before the ramp.
   * Returns the speed at the ramp, whether the car came over its edge, and what it hit before it had
   * landed. A driver who is too fast for the bend misses the ramp.
   */
  function boosted(ramp: Ramp, way: Way, boostFrom: number, grid = gridWith(ramp)) {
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
    const grid = gridWith(ramp);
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
    "ramp %i: every flight is free up to well above the fastest run-up",
    (index, ramp) => {
      const { found, hits } = RUN_UPS[index] as (typeof RUN_UPS)[number];
      const grid = gridWith(ramp);
      const flights = (kmh: number) => [-10, 0, 10].map((lean) => flight(ramp, kmh, lean, grid));
      const free = ["nothing", "nothing", "nothing"];
      for (let kmh = 80; kmh < (hits ?? TOP + 1); kmh += 5)
        expect(flights(kmh), `${kmh} km/h`).toEqual(free);
      if (hits !== undefined) expect(flights(hits)).not.toEqual(free);
      expect((hits ?? TOP) - found).toBeGreaterThanOrEqual(15);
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
      expect(kmh, JSON.stringify(way)).toBeGreaterThan(found - (whole ? 1 : 10));
    },
    60_000,
  );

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
      const grid = withParkedCars(world.grid, sites);
      const events: CarEvent[] = [];
      let session = { ...newCarSession(start), car: start };
      while (!events.some(({ type }) => type === "land")) {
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
      expect(loss).toBeLessThan(5);
    },
  );
});
