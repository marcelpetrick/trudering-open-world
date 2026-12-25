// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: the check that the robot uses finds a broken number wherever it is.
import { describe, expect, it } from "vitest";
import { brokenNumber } from "./numbers";

describe("REQ-080 a broken number", () => {
  it("is found in an object, a list, a typed array and a map, with its path", () => {
    expect(brokenNumber({ car: { x: 1, speed: NaN } })).toBe("car.speed is NaN");
    expect(brokenNumber({ cars: [{ x: 1 }, { x: -Infinity }] })).toBe("cars.1.x is -Infinity");
    expect(brokenNumber({ matrix: Float32Array.of(1, NaN) })).toBe("matrix.1 is NaN");
    expect(brokenNumber(new Map([["wall", { gap: Infinity }]]))).toBe("wall.gap is Infinity");
  });
  it("is not there in whole numbers, texts, functions and nothing", () => {
    expect(brokenNumber({ x: 0, y: -1.5, name: "NaN", none: undefined, no: null })).toBeUndefined();
    expect(brokenNumber({ step: () => NaN, on: true })).toBeUndefined();
  });
});
