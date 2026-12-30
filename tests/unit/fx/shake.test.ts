// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import {
  CRASH_SHAKE_SECONDS,
  SHAKE_KMH,
  SHAKE_SECONDS,
  blastShare,
  cameraShake,
  crashShake,
  crashStrength,
} from "../../../src/fx/shake";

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

test("REQ-104 a blast shakes whoever is near it, and nobody from 40 m on", () => {
  expect([0, 10, 40, 41].map(blastShare)).toEqual([1, 0.75, 0, 0]);
});

test("REQ-039 a strong hit shakes the camera briefly and a little", () => {
  expect(CRASH_SHAKE_SECONDS).toBe(0.35);
  let largest = 0;
  for (let age = 0; age < CRASH_SHAKE_SECONDS; age += 0.005) {
    const { x, y, z } = crashShake(age, 1);
    largest = Math.max(largest, Math.hypot(x, y, z));
  }
  expect(largest).toBeGreaterThan(0.08);
  expect(largest).toBeLessThanOrEqual(Math.sqrt(3) * 0.12);
  expect(crashShake(CRASH_SHAKE_SECONDS, 1)).toEqual({ x: 0, y: 0, z: 0 });
  expect(crashShake(-0.01, 1)).toEqual({ x: 0, y: 0, z: 0 });
  expect(crashShake(0.05, 0.5).y).toBeCloseTo(crashShake(0.05, 1).y / 2, 12);
});

test("REQ-039 the shake starts at SHAKE_KMH and is full at 100 km/h", () => {
  expect(SHAKE_KMH).toBe(30);
  expect(crashStrength(29.9 / 3.6)).toBe(0);
  expect(crashStrength(30 / 3.6)).toBeCloseTo(0.3, 12);
  expect(crashStrength(65 / 3.6)).toBeCloseTo(0.65, 12);
  expect(crashStrength(100 / 3.6)).toBeCloseTo(1, 12);
  expect(crashStrength(200 / 3.6)).toBe(1);
});
