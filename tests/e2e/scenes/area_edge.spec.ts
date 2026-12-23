// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-049: at the outer edge of the Markgrafenschule circle, far from the Turnerschule circle,
// the walker and the car stop inside the area, and the airplane (REQ-057) stays within 150 m of
// the circles and inside the bounds.
import { expect, test } from "@playwright/test";
import { captureSceneFailure, down, runScene, tap } from "../helpers/scene";
import { areaBounds, areaCircles } from "../helpers/sceneWorld";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

const [centreX, centreZ, radius] = areaCircles[1] ?? [NaN, NaN, NaN];
/** The fly margin in src/main.ts. */
const FLY_MARGIN = 150;
/** North-west of the Markgrafenschule: no wall, tree, post or fence within 4 m of the run. */
const CLEAR_EDGE = 220;
/** South-west: the margin is reached before the bounds (1,556 m from the centre at the corner). */
const FLY_SOUTH_WEST = 135;

function fromCentre({ x, z }: { x: number; z: number }) {
  return Math.hypot(x - centreX, z - centreZ);
}

/** A point at the given distance from the Markgrafenschule, facing away from it. */
function outward(degrees: number, distance: number) {
  const ux = Math.cos((degrees * Math.PI) / 180);
  const uz = Math.sin((degrees * Math.PI) / 180);
  return { x: centreX + distance * ux, z: centreZ + distance * uz, heading: Math.atan2(ux, uz) };
}

/** Take off near the edge, climb above the trees and fly outwards at full speed. */
const FLIGHT = [...tap("KeyV"), down("Space", 1), down("ShiftLeft", 1), down("KeyW", 30)];

test("REQ-049 the walker runs out of the Markgrafenschule circle and stops at its edge", async ({
  page,
}, info) => {
  const { first, last, trace } = await runScene(page, info, {
    mode: "walk",
    player: outward(CLEAR_EDGE, radius - 3),
    ticks: 180,
    inputs: [down("KeyW"), down("ShiftLeft")],
  });
  expect(fromCentre(first.player)).toBeCloseTo(radius - 3, 6);
  // Without the edge the run of 12 m ends 9 m outside the circle.
  expect(trace.filter(({ player }) => fromCentre(player) > radius)).toEqual([]);
  expect(fromCentre(last.player)).toBeGreaterThan(radius - 0.1);
  expect(trace.every(({ mode, contacts }) => mode === "walk" && contacts.length === 0)).toBe(true);
});

test("REQ-049 the car drives out of the Markgrafenschule circle and stops at its edge", async ({
  page,
}, info) => {
  const { first, last, trace } = await runScene(page, info, {
    mode: "car",
    car: outward(CLEAR_EDGE, radius - 8),
    ticks: 240,
    inputs: [down("KeyW")],
  });
  expect(fromCentre(first.car)).toBeCloseTo(radius - 8, 6);
  expect(trace.filter(({ car }) => fromCentre(car) > radius)).toEqual([]);
  expect(fromCentre(last.car)).toBeGreaterThan(radius - 0.5);
  expect(last.car.speed).toBe(0);
  expect(trace.every(({ mode, contacts }) => mode === "car" && contacts.length === 0)).toBe(true);
});

test("REQ-049 REQ-057 the airplane goes no further than 150 m beyond the Markgrafenschule circle", async ({
  page,
}, info) => {
  const { trace } = await runScene(page, info, {
    mode: "walk",
    player: outward(FLY_SOUTH_WEST, radius - 3),
    ticks: 300,
    inputs: FLIGHT,
  });
  expect(
    trace.slice(1).filter(({ camera }) => fromCentre(camera.target) > radius + FLY_MARGIN + 1e-6),
  ).toEqual([]);
  // It gets there, and then flies on along the edge as along a wall.
  const farthest = Math.max(...trace.slice(1).map(({ camera }) => fromCentre(camera.target)));
  expect(farthest).toBeGreaterThan(radius + FLY_MARGIN - 0.1);
  expect(trace.slice(1).every(({ mode }) => mode === "fly")).toBe(true);
});

test("REQ-049 REQ-057 the airplane flies on along the west bounds of the world", async ({
  page,
}, info) => {
  const { last, trace } = await runScene(page, info, {
    mode: "walk",
    player: outward(180, radius - 3),
    ticks: 300,
    inputs: FLIGHT,
  });
  const { xMin, zMin, xMax, zMax } = areaBounds;
  expect(
    trace.filter(({ camera: { target } }) => {
      return target.x < xMin || target.x > xMax || target.z < zMin || target.z > zMax;
    }),
  ).toEqual([]);
  const along = trace.filter(({ camera: { target } }) => Math.abs(target.x - xMin) < 1e-6);
  expect(along.length).toBeGreaterThan(0);
  const [reached] = along as [(typeof along)[number]];
  expect(Math.abs(last.camera.target.z - reached.camera.target.z)).toBeGreaterThan(5);
});
