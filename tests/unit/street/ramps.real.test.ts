// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-067: the ramps of the shipped map. Every one has free ground around it, and a car that jumps
// from it at 60, 100 or 140 km/h meets nothing before it has rolled out.
import { writeFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import type { CarState } from "../../../src/car/physics";
import { newCarSession, stepCarSession, type CarEvent } from "../../../src/car/session";
import { buggy, redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { CAR_MIX, CAR_SHAPES, POLICE_VARIANT } from "../../../src/cars/carShapes";
import type { CarBox } from "../../../src/cars/collision";
import type { OrientedSite } from "../../../src/street/furniture";
import { parkedBoxes, withParkedCars } from "../../../src/street/parkedCars";
import {
  nearWalk,
  placeRamps,
  rampObstacle,
  RAMP_WIDTH,
  withRamps,
  type Ramp,
} from "../../../src/street/ramps";
import { JUMP, PARKED_AT } from "../../e2e/helpers/roofJump";
import { greyPixels, loadRealWorld } from "../realWorld";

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

  test.each(ramps.map((ramp, index) => [index, ramp] as const))(
    "ramp %i: the jumps are free at 60, 100 and 140 km/h",
    (index, ramp) => {
      const { ring, passing } = rampObstacle(ramp);
      const own = createCarCollisionGrid([ring], [], 12, "fence", passing);
      const cells = new Map(world.grid.cells);
      for (const [key, items] of own.cells) cells.set(key, [...(cells.get(key) ?? []), ...items]);
      const grid = { ...world.grid, cells };
      const rows: string[] = [];
      const jump = (kmh: number, spec: VehicleSpec) => {
        const [x, z] = around(ramp, -25, 0);
        const { heading } = ramp;
        const start: CarState = { x, z, heading, speed: kmh / 3.6, steerAngle: 0 };
        let session = { ...newCarSession(start), car: start };
        const lands = [];
        const far = () => Math.hypot(session.car.x - x, session.car.z - z);
        while (far() < 25 + ramp.length + 85) {
          const next = stepCarSession(session, { ...idle, throttle: 0.4 }, grid, {
            spawn: start,
            spec,
            road: { groundAt, surfaceAt: world.surfaceAt },
            surfaceAt: world.surfaceAt,
          });
          for (const event of next.events) {
            // Only the ground itself may hurt.
            if (event.type === "crash") expect(event.crash.kind).toBe("ground");
            if (event.type === "land") lands.push(event);
          }
          session = next.session;
        }
        // A bump of the meadow can throw the car a little too; the ramp makes the longest jump.
        const [first] = lands.sort((a, b) => b.length - a.length);
        const loss = 100 - session.damage.health;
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
        return { first, loss };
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
      // For the tables in the documents: RAMP_TABLE is the start of a file name.
      const table = process.env.RAMP_TABLE;
      if (table) writeFileSync(`${table}${index}.txt`, rows.join("\n"));
    },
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
