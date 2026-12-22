// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057: V lands on free ground near the point below the airplane.
import { expect, it, vi } from "vitest";
import { LANDING_RANGE, landingSpot } from "../../../src/plane/landing";

it("lands right below when the ground is free", () => {
  expect(landingSpot({ x: 3, z: 4 }, () => true)).toEqual({ x: 3, z: 4 });
});

it("finds the nearest free ground beside a house", () => {
  const free = (x: number, z: number) => Math.abs(x) > 6 || Math.abs(z) > 10;
  const spot = landingSpot({ x: 1, z: 0 }, free);
  expect(spot && free(spot.x, spot.z)).toBe(true);
  // The east wall is 5 m away; the rings are 1 m apart.
  expect(Math.hypot((spot?.x ?? NaN) - 1, spot?.z ?? NaN)).toBeLessThan(6.5);
});

it("gives up when nothing is free within range", () => {
  const free = vi.fn<(x: number, z: number) => boolean>(() => false);
  expect(landingSpot({ x: 0, z: 0 }, free)).toBeUndefined();
  const farthest = Math.max(...free.mock.calls.map(([x, z]) => Math.hypot(x, z)));
  expect(farthest).toBeCloseTo(LANDING_RANGE, 6);
});
