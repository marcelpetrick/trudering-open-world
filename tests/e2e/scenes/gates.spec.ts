// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-018, REQ-059, CR-09: the mapped gates in the fences of the schools are open. At the south gate
// of the Turnerschule a walker and a slow car get in. The fence beside the gate stops the walker and
// falls at a small bump of a car.
import { CAR_LENGTH } from "../../../src/car/spec";
import { RADIUS } from "../../../src/game/walker";
import { expect, test } from "../helpers/test";
import { captureSceneFailure, down, runScene } from "../helpers/scene";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

/** The gate of 4 m on the shipped fence, and the way out through it, square to the fence. */
const GATE = { x: 78.58, z: 192.74 };
const OUT = { x: 0.58, z: 0.8146 };
const HEADING = Math.atan2(-OUT.x, -OUT.z);

/** How far (m) a place is outside the fence. */
const outside = ({ x, z }: { x: number; z: number }) => (x - GATE.x) * OUT.x + (z - GATE.z) * OUT.z;

/** How far (m) a place is west of the middle of the gate. */
const aside = ({ x, z }: { x: number; z: number }) => (z - GATE.z) * OUT.x - (x - GATE.x) * OUT.z;

/** A place `away` metres outside the fence and `west` metres west of the middle of the gate. */
const start = (away: number, west = 0) => ({
  x: GATE.x + away * OUT.x - west * OUT.z,
  z: GATE.z + away * OUT.z + west * OUT.x,
  heading: HEADING,
});

/** The car drives for 4 s from this speed (km/h), without gas or with the keys. */
const roll = (away: number, west: number, kmh = 10, inputs: ReturnType<typeof down>[] = []) => ({
  mode: "car" as const,
  car: { ...start(away, west), speedMps: kmh / 3.6 },
  ticks: 240,
  inputs,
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

test("REQ-018 the fence stops a walker, who gets in through its gate", async ({ page }, info) => {
  // They run against the fence 5 m beside the gate, and after 2 s along it to the right.
  const { trace, last } = await runScene(page, info, {
    mode: "walk",
    player: start(4, 5),
    ticks: 270,
    inputs: [down("KeyW"), down("ShiftLeft"), down("KeyD", 120)],
  });
  const beside = trace.slice(90, 121).map(({ player }) => player);
  for (const player of beside) {
    expect(outside(player)).toBeCloseTo(RADIUS, 1);
    expect(aside(player)).toBeCloseTo(5, 1);
  }
  // On the way along the fence nobody gets through it, only between the posts of the gate.
  const through = trace.find(({ player }) => outside(player) < 0)?.player;
  expect(through && Math.abs(aside(through))).toBeLessThan(2);
  expect(outside(last.player)).toBeLessThan(-2);
});

test("REQ-059 a car drives through the open gate of the school", async ({ page }, info) => {
  // A surveyed tree stands 1.1 m east of the middle, so the car keeps to the west. On the grass it
  // rolls less than 6 m.
  const { trace, last } = await runScene(page, info, roll(3, 0.5));
  expect(trace.flatMap(({ contacts }) => contacts)).toEqual([]);
  // The whole car is inside.
  expect(outside(last.car)).toBeLessThan(-CAR_LENGTH / 2);
});

test("REQ-059 the school fence 8 m beside the gate falls at a push from standing", async ({
  page,
}, info) => {
  const { last } = await runScene(page, info, roll(CAR_LENGTH / 2 + 0.1, 8, 0, [down("KeyW")]));
  expect(outside(last.car)).toBeLessThan(0);
  expect(await page.evaluate(() => window.__game?.car.health)).toBe(100);
});
