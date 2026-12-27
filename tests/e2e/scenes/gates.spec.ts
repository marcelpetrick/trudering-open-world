// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-018, REQ-059: the mapped gates in the fences of the schools are open. At the south gate of the
// Turnerschule a walker and a slow car get in. The fence beside the gate stops the slow car. A walker
// passes every fence (A-7), so the car has to show that the fence stands.
import { CAR_LENGTH } from "../../../src/car/spec";
import { expect, test } from "../helpers/test";
import { captureSceneFailure, down, runScene } from "../helpers/scene";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

/** The gate of 4 m on the shipped fence, and the way out through it, square to the fence. */
const GATE = { x: 78.58, z: 192.74 };
const OUT = { x: 0.58, z: 0.8146 };
const HEADING = Math.atan2(-OUT.x, -OUT.z);

/** How far (m) a place is outside the fence. */
const outside = ({ x, z }: { x: number; z: number }) => (x - GATE.x) * OUT.x + (z - GATE.z) * OUT.z;

/** A place `away` metres outside the fence and `aside` metres west of the middle of the gate. */
const start = (away: number, aside = 0) => ({
  x: GATE.x + away * OUT.x - aside * OUT.z,
  z: GATE.z + away * OUT.z + aside * OUT.x,
  heading: HEADING,
});

/** The car rolls for 4 s from 10 km/h without gas, too slow to break a fence. */
const roll = (away: number, aside: number) => ({
  mode: "car" as const,
  car: { ...start(away, aside), speedMps: 10 / 3.6 },
  ticks: 240,
  inputs: [],
});

test("REQ-018 a walker gets into the school yard through the open gate", async ({ page }, info) => {
  const { first, last } = await runScene(page, info, {
    mode: "walk",
    player: start(4),
    ticks: 150,
    inputs: [down("KeyW"), down("ShiftLeft")],
  });
  expect(outside(first.player)).toBeCloseTo(4, 1);
  expect(outside(last.player)).toBeLessThan(-4);
});

test("REQ-059 a car drives through the open gate of the school", async ({ page }, info) => {
  // A surveyed tree stands 1.1 m east of the middle, so the car keeps to the west. On the grass it
  // rolls less than 6 m.
  const { trace, last } = await runScene(page, info, roll(3, 0.5));
  expect(trace.flatMap(({ contacts }) => contacts)).toEqual([]);
  // The whole car is inside.
  expect(outside(last.car)).toBeLessThan(-CAR_LENGTH / 2);
});

test("REQ-059 the school fence 8 m beside the gate stops a slow car", async ({ page }, info) => {
  const { trace } = await runScene(page, info, roll(5, 8));
  const nearest = Math.min(...trace.map(({ car }) => outside(car)));
  expect(nearest).toBeGreaterThan(1.5);
  expect(nearest).toBeLessThan(4);
});
