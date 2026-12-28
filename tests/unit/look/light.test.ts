// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: one state of the light, which shadows, rooms and car paint read.
import { afterEach, describe, expect, it } from "vitest";
import { DAY, light, unlit, type LightState } from "../../../src/look/light";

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

  it("REQ-075 has a day without lamps, haze of its own or anything dimmed", () => {
    const { haze, exposure, unlit: share, lamps, sun, sky } = DAY;
    expect({ haze, exposure, share, lamps, sun, sky }).toEqual({
      ...{ haze: undefined, exposure: 1, share: 1, lamps: 0, sun: 1, sky: 1 },
    });
  });

  it("REQ-075 gives the brightness of things without light to the shaders, and the day undoes a night", () => {
    const uniform = unlit;
    const night: LightState = { ...DAY, haze: 0x101828, exposure: 0.9, unlit: 0.25, lamps: 1 };
    light.set(night);
    expect([light.now, uniform.value]).toEqual([night, 0.25]);
    light.set(DAY);
    expect(light.now).toEqual(DAY);
    // The shaders keep the object, so it is the same one.
    expect(uniform).toBe(unlit);
    expect(uniform.value).toBe(1);
  });
});
