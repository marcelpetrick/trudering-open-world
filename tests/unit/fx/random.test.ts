// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import { createRandom } from "../../../src/fx/random";

test("a seeded generator repeats its numbers, stays in [0, 1) and spans the range", () => {
  const first = createRandom(42);
  const second = createRandom(42);
  const values = Array.from({ length: 1000 }, () => first());
  expect(Array.from({ length: 1000 }, () => second())).toEqual(values);
  expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...values)).toBeLessThan(1);
  expect(Math.min(...values)).toBeLessThan(0.01);
  expect(Math.max(...values)).toBeGreaterThan(0.99);
  expect(createRandom(43)()).not.toBe(createRandom(42)());
});
