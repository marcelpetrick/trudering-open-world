// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-069: the sports ground at Feldbergstraße. The gates in the fence around the artificial turf
// are open: a walker and a slow car get in, and the car breaks nothing there. Beside a gate the slow
// car tears the fence (REQ-059), so the fence stands there.
import { expect, test, type Page } from "../helpers/test";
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

/** The car rolls for 4 s from 10 km/h without gas. */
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

/** The kinds of all things that broke. */
const broken = (page: Page) =>
  page.evaluate(() => window.__game?.broken.things.map(({ kind }) => kind));

test("REQ-069 a car drives through the open gate", async ({ page }, info) => {
  const { last } = await runScene(page, info, roll(0));
  expect(outside(last.car)).toBeLessThan(-2);
  expect(await broken(page)).toEqual([]);
});

test("REQ-069 a slow car tears the fence beside the gate", async ({ page }, info) => {
  const { last } = await runScene(page, info, roll(8));
  expect(outside(last.car)).toBeLessThan(1.5);
  expect(await broken(page)).toEqual(["fence"]);
});
