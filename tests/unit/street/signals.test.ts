// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { carAspect, CYCLE_SECONDS, pedAspect } from "../../../src/street/signals";

describe("traffic light cycle", () => {
  it("runs green, amber, red and red+amber for group 0", () => {
    expect([0, 11.9, 12, 14.9, 15, 30.9, 31, 31.9].map((t) => carAspect(t, 0))).toEqual([
      "green",
      "green",
      "amber",
      "amber",
      "red",
      "red",
      "redAmber",
      "redAmber",
    ]);
    expect(carAspect(CYCLE_SECONDS, 0)).toBe("green");
  });

  it("shifts group 1 by half a cycle", () => {
    expect([0, 15, 16, 28, 31].map((t) => carAspect(t, 1))).toEqual([
      "red",
      "redAmber",
      "green",
      "amber",
      "red",
    ]);
  });

  it("never lets both groups drive at the same time", () => {
    for (let t = 0; t < 2 * CYCLE_SECONDS; t += 0.1) {
      expect(carAspect(t, 0) === "red" || carAspect(t, 1) === "red").toBe(true);
    }
  });

  it("keeps one second without a driving group between the groups", () => {
    const stands = (aspect: string) => aspect === "red" || aspect === "redAmber";
    for (const start of [15, 31]) {
      for (let t = start; t < start + 1; t += 0.1) {
        expect([carAspect(t, 0), carAspect(t, 1)].every(stands)).toBe(true);
      }
    }
    expect([carAspect(14.9, 0), carAspect(16, 1), carAspect(30.9, 1), carAspect(32, 0)]).toEqual([
      "amber",
      "green",
      "amber",
      "green",
    ]);
  });

  it("wraps a negative clock into the cycle", () => {
    expect(CYCLE_SECONDS).toBe(32);
    expect([carAspect(-0.5, 0), carAspect(-0.5, 1)]).toEqual(["redAmber", "red"]);
  });

  it("lets pedestrians walk only while the road they cross shows red", () => {
    expect([15.9, 16, 26.9, 27].map((t) => pedAspect(t, 0))).toEqual([
      "red",
      "green",
      "green",
      "red",
    ]);
    for (let t = 0; t < CYCLE_SECONDS; t += 0.1) {
      for (const group of [0, 1]) {
        if (pedAspect(t, group) === "green") expect(carAspect(t, group)).toBe("red");
      }
    }
  });
});
