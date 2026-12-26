// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: one state of the light, which shadows, rooms and car paint read.
import { afterEach, describe, expect, it } from "vitest";
import { DAY, light } from "../../../src/look/light";

afterEach(() => {
  light.set(DAY);
});

describe("REQ-079 the state of the light", () => {
  it("starts as the day", () => {
    expect(light.now).toEqual(DAY);
  });

  it("has the sun of a summer afternoon in the south-west", () => {
    const { x, y, z } = DAY.toSun;
    // x is east and z is south.
    expect([x, y, z]).toEqual([-85, 145, 55]);
    const height = (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI;
    expect(height).toBeCloseTo(55.1, 1);
  });

  it("changes only what is named, and says that it has changed", () => {
    const { version } = light;
    light.set({ toSun: { x: 10, y: 100, z: 20 }, sun: 0.5 });
    expect(light.now).toEqual({ ...DAY, toSun: { x: 10, y: 100, z: 20 }, sun: 0.5 });
    expect(light.version).toBe(version + 1);
  });
});
