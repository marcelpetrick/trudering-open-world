// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-095: how long a tank has been standing, measured on the ground.
import { describe, expect, it } from "vitest";
import { createStandstill, STANDSTILL_RANGE } from "../../../src/police/standstill";

/** The answers for places along x. */
function stand(places: readonly number[], standstill = createStandstill()) {
  return places.map((x) => standstill.step({ x, z: 7 }));
}
const still = (count: number, x = 0) => Array.from({ length: count }, () => x);

describe("the standstill on the ground (REQ-095)", () => {
  it("is exactly 2 s long after 120 steps in one place", () => {
    const seconds = stand(still(121));
    expect(seconds[0]).toBe(0);
    expect(seconds[119]).toBeLessThan(2);
    expect(seconds[120]).toBe(2);
  });

  it("goes on while the vehicle stays within half a metre, in every direction", () => {
    expect(stand([...still(61), STANDSTILL_RANGE, -STANDSTILL_RANGE]).at(-1)).toBeCloseTo(
      62 / 60,
      9,
    );
    const standstill = createStandstill();
    standstill.step({ x: 0, z: 0 });
    expect(standstill.step({ x: 0.3, z: 0.4 })).toBeCloseTo(1 / 60, 9);
    expect(standstill.step({ x: 0.31, z: 0.4 })).toBe(0);
  });

  it("starts again where the vehicle got to, when it moved farther than that", () => {
    const seconds = stand([...still(61), 0.51, 1, 1.02]);
    // 0.51 is the new place: 1 is within half a metre of it, 1.02 is not.
    expect(seconds.slice(60).map((value) => Math.round(value * 60))).toEqual([60, 0, 1, 0]);
  });

  it("never gets long while the vehicle drives, also slowly", () => {
    const slow = Array.from({ length: 600 }, (_, i) => (i * 0.5) / 60);
    expect(Math.max(...stand(slow))).toBeLessThan(1.05);
  });

  it("starts again after a reset", () => {
    const standstill = createStandstill();
    stand(still(121), standstill);
    standstill.reset();
    expect(stand(still(2), standstill)).toEqual([0, 1 / 60]);
  });
});
