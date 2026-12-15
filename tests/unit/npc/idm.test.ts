// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { IDM, idmAcceleration } from "../../../src/npc/idm";

describe("intelligent driver model", () => {
  it("uses the town values of the traffic requirement", () => {
    expect(IDM).toEqual({
      maxAcceleration: 1.5,
      comfortableBraking: 2,
      timeHeadway: 1.5,
      minimumGap: 2,
      exponent: 4,
      hardestBraking: 8,
    });
  });

  it("accelerates at the full rate from rest on a free road", () => {
    expect(idmAcceleration(0, 13.9, Infinity, 0)).toBe(IDM.maxAcceleration);
  });

  it("holds the desired speed and slows down above it", () => {
    expect(idmAcceleration(10, 10, Infinity, 0)).toBe(0);
    expect(idmAcceleration(12, 10, Infinity, 0)).toBeCloseTo(IDM.maxAcceleration * (1 - 1.2 ** 4));
  });

  it("follows a leader with the safe time gap", () => {
    // s* = 2 + 10 * 1.5 = 17 m; a = 1.5 (1 - (10 / 13.9)^4 - (17 / 30)^2).
    const expected = 1.5 * (1 - (10 / 13.9) ** 4 - (17 / 30) ** 2);
    expect(idmAcceleration(10, 13.9, 30, 0)).toBeCloseTo(expected, 12);
  });

  it("stands still at the minimum gap behind a stopped car", () => {
    expect(idmAcceleration(0, 13.9, IDM.minimumGap, 0)).toBe(0);
  });

  it("brakes harder when closing in and caps the braking", () => {
    const calm = idmAcceleration(10, 13.9, 40, 0);
    const closing = idmAcceleration(10, 13.9, 40, 5);
    expect(closing).toBeLessThan(calm);
    expect(idmAcceleration(14, 13.9, 1, 14)).toBe(-IDM.hardestBraking);
    expect(idmAcceleration(14, 13.9, -2, 14)).toBe(-IDM.hardestBraking);
  });
});
