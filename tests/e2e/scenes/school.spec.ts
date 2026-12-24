// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-069: the sports ground at Feldbergstraße. The gates in the fence around the artificial turf
// are open: a walker and a slow car get in. The fence beside a gate stops the slow car (REQ-059).
// A walker passes every fence (A-7), so the car has to show that the fence stands.
import { expect, test } from "@playwright/test";
import { captureSceneFailure, down, runScene } from "../helpers/scene";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

/** The gate on the east side, on the way from the running track, and the way out through it. */
const GATE = { x: -2127.45, z: -365.43 };
const OUT = { x: 0.93, z: 0.367 };
const HEADING = Math.atan2(-OUT.x, -OUT.z);

/** How far (m) a place is outside the fence. */
const outside = ({ x, z }: { x: number; z: number }) => (x - GATE.x) * OUT.x + (z - GATE.z) * OUT.z;

/** A place `away` metres outside the fence and `aside` metres beside the middle of the gate. */
const start = (away: number, aside = 0) => ({
  x: GATE.x + away * OUT.x - aside * OUT.z,
  z: GATE.z + away * OUT.z + aside * OUT.x,
  heading: HEADING,
});

/** The car rolls for 4 s from 10 km/h without gas, too slow to break a fence. */
const roll = (aside: number) => ({
  mode: "car" as const,
  car: { ...start(5, aside), speedMps: 10 / 3.6 },
  ticks: 240,
  inputs: [],
});

test("REQ-069 a walker gets onto the artificial turf through the open gate", async ({
  page,
}, info) => {
  const { first, last } = await runScene(page, info, {
    mode: "walk",
    player: start(4),
    ticks: 150,
    inputs: [down("KeyW"), down("ShiftLeft")],
  });
  expect(outside(first.player)).toBeCloseTo(4, 1);
  expect(outside(last.player)).toBeLessThan(-4);
});

test("REQ-069 a car drives through the open gate", async ({ page }, info) => {
  const { last } = await runScene(page, info, roll(0));
  expect(outside(last.car)).toBeLessThan(-2);
});

test("REQ-069 the fence beside the gate stops a slow car", async ({ page }, info) => {
  const { trace } = await runScene(page, info, roll(8));
  const nearest = Math.min(...trace.map(({ car }) => outside(car)));
  expect(nearest).toBeGreaterThan(1.5);
  expect(nearest).toBeLessThan(4);
});
