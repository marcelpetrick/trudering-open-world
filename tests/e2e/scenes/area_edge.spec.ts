// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-049: at the outer edge of the Markgrafenschule circle, far from the Turnerschule circle,
// the walker and the car stop inside the area, and the fly target stays within 150 m of the
// circles and inside the bounds.
import { expect, test } from "@playwright/test";
import { captureSceneFailure, down, runScene } from "../helpers/scene";
import { areaBounds, areaCircles, terrainAt } from "../helpers/sceneWorld";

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

/** A level fly camera 20 m behind the target, both 40 m above the ground at the target. */
function levelCamera(degrees: number, distance: number) {
  const eye = outward(degrees, distance - 20);
  const target = outward(degrees, distance);
  const y = terrainAt(target) + 40;
  return { eye: { x: eye.x, y, z: eye.z }, target: { x: target.x, y, z: target.z } };
}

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

test("REQ-049 the fly target stops 150 m beyond the Markgrafenschule circle", async ({
  page,
}, info) => {
  const { first, last, trace } = await runScene(page, info, {
    mode: "fly",
    returnTo: "walk",
    camera: levelCamera(FLY_SOUTH_WEST, radius + FLY_MARGIN - 30),
    ticks: 120,
    inputs: [down("KeyW")],
  });
  expect(fromCentre(first.camera.target)).toBeCloseTo(radius + FLY_MARGIN - 30, 3);
  // Without the margin the 60 m flight ends 30 m beyond it.
  expect(
    trace.filter(({ camera }) => fromCentre(camera.target) > radius + FLY_MARGIN + 1e-6),
  ).toEqual([]);
  expect(fromCentre(last.camera.target)).toBeGreaterThan(radius + FLY_MARGIN - 0.1);
  expect(trace.every(({ mode }) => mode === "fly")).toBe(true);
});

test("REQ-049 the fly target stops at the west bounds of the world", async ({ page }, info) => {
  const { last, trace } = await runScene(page, info, {
    mode: "fly",
    returnTo: "walk",
    camera: levelCamera(180, radius + 70),
    ticks: 120,
    inputs: [down("KeyW")],
  });
  const { xMin, zMin, xMax, zMax } = areaBounds;
  expect(
    trace.filter(({ camera: { target } }) => {
      return target.x < xMin || target.x > xMax || target.z < zMin || target.z > zMax;
    }),
  ).toEqual([]);
  expect(last.camera.target.x).toBe(xMin);
});
