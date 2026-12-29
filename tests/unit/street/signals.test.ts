// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { carAspect, CYCLE_SECONDS, pedAspect } from "../../../src/street/signals";

describe("traffic light cycle", () => {
  it("shows the main road green for 20 s, amber for 3 s, then red and red with amber", () => {
    expect([0, 19.9, 20, 22.9, 23, 40.9, 41, 41.9].map((t) => carAspect(t, 0))).toEqual([
      "green",
      "green",
      "amber",
      "amber",
      "red",
      "red",
      "redAmber",
      "redAmber",
    ]);
    expect(CYCLE_SECONDS).toBe(42);
    expect(carAspect(CYCLE_SECONDS, 0)).toBe("green");
  });

  it("shows the crossing road green for 12 s while the main road waits", () => {
    expect([0, 23.9, 24, 25, 36.9, 37, 39.9, 40].map((t) => carAspect(t, 1))).toEqual([
      "red",
      "red",
      "redAmber",
      "green",
      "green",
      "amber",
      "amber",
      "red",
    ]);
  });

  it("never lets both groups drive, and stops both for 2 s between them", () => {
    const drives = (t: number, group: number) => ["green", "amber"].includes(carAspect(t, group));
    let nobody = 0;
    for (let tenth = 0; tenth < 420; tenth++) {
      const driving = [0, 1].filter((group) => drives(tenth / 10, group));
      expect(driving.length).toBeLessThan(2);
      if (driving.length === 0) nobody++;
    }
    expect(nobody).toBe(40);
  });

  it("wraps a negative clock into the cycle", () => {
    expect([carAspect(-0.5, 0), carAspect(-0.5, 1)]).toEqual(["redAmber", "red"]);
  });

  it("lets people start with the green of the other road, and gives them 8 s to get over", () => {
    expect([24.9, 25, 33.9, 34].map((t) => pedAspect(t, 0))).toEqual([
      "red",
      "green",
      "green",
      "red",
    ]);
    expect([41.9, 0, 16.9, 17].map((t) => pedAspect(t, 1))).toEqual([
      "red",
      "green",
      "green",
      "red",
    ]);
    for (let t = 0; t < CYCLE_SECONDS; t += 0.1)
      for (const group of [0, 1])
        if (pedAspect(t, group) === "green")
          for (const later of [0, 6.9]) expect(carAspect(t + later, group)).toBe("red");
  });
});
