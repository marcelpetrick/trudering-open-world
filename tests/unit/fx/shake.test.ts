// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import { SHAKE_SECONDS, cameraShake } from "../../../src/fx/shake";

test("the camera shakes hardest at once, fades out, and is still after SHAKE_SECONDS", () => {
  expect(SHAKE_SECONDS).toBe(1.2);
  const size = (age: number) => {
    const { x, y, z } = cameraShake(age, 1);
    return Math.hypot(x, y, z);
  };
  let early = 0;
  let late = 0;
  for (let age = 0; age < 0.3; age += 0.01) early = Math.max(early, size(age));
  for (let age = 0.9; age < SHAKE_SECONDS; age += 0.01) late = Math.max(late, size(age));
  expect(early).toBeGreaterThan(0.25);
  expect(early).toBeLessThanOrEqual(Math.sqrt(3) * 0.4);
  expect(late).toBeLessThan(0.05);
  expect(cameraShake(SHAKE_SECONDS, 1)).toEqual({ x: 0, y: 0, z: 0 });
  expect(cameraShake(-1, 1)).toEqual({ x: 0, y: 0, z: 0 });
  // Strength scales the offset.
  expect(cameraShake(0.1, 0.5).x).toBeCloseTo(cameraShake(0.1, 1).x / 2, 12);
});
