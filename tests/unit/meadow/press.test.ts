// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: who presses the grass down.
import { expect, it } from "vitest";
import { pressesOf } from "../../../src/meadow/press";

const spec = { length: 4.4, width: 1.8 };
const DRIVEN = { figure: undefined, blanket: undefined, car: { x: 5, z: 6, heading: 1 }, spec };
const FIGURE = { x: 1, z: 2 };

it("REQ-079 the grass gives way below the whole vehicle and around the feet", () => {
  const [feet, car] = pressesOf({ ...DRIVEN, figure: FIGURE });
  expect(feet).toEqual({ x: 1, z: 2, radius: 0.22 });
  expect(car).toMatchObject({ x: 5, z: 6, heading: 1, radius: 0.9 });
  expect(car.half).toBeCloseTo(1.3);
});

it("REQ-079 the blanket of the picnic lies flat, and who is not in the picture presses nothing", () => {
  const [blanket] = pressesOf({ ...DRIVEN, figure: FIGURE, blanket: { x: 3, z: 4 } });
  expect(blanket).toMatchObject({ x: 3, z: 4 });
  // It covers the corners of the blanket better than its sides.
  expect(blanket?.radius).toBeGreaterThan(0.8);
  expect(pressesOf(DRIVEN)[0]).toBeUndefined();
});

it("REQ-079 a vehicle wider than long is a point", () => {
  const short = { ...DRIVEN, spec: { length: 1, width: 2 } };
  expect(pressesOf(short)[1].half).toBe(0);
});
