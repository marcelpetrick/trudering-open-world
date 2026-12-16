// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-029: frames per second over the last 0.5 s, updated twice per second.
import { describe, expect, it } from "vitest";
import { createFpsMeter, fpsText } from "../../../src/ui/fps";

describe("fps meter", () => {
  it("reports nothing until half a second has passed", () => {
    const meter = createFpsMeter();
    expect(meter.frame(0)).toBeUndefined();
    expect(meter.frame(250)).toBeUndefined();
    expect(meter.frame(499)).toBeUndefined();
  });

  it("counts the frames of each half second", () => {
    const meter = createFpsMeter();
    meter.frame(0);
    let reading;
    for (let i = 1; i <= 30; i++) reading = meter.frame((i * 1000) / 60) ?? reading;
    expect(reading?.fps).toBeCloseTo(60, 6);
    expect(reading?.ms).toBeCloseTo(1000 / 60, 6);
  });

  it("starts a new window after each reading", () => {
    const meter = createFpsMeter();
    meter.frame(0);
    expect(meter.frame(500)).toEqual({ fps: 2, ms: 500 });
    expect(meter.frame(600)).toBeUndefined();
    expect(meter.frame(1000)).toEqual({ fps: 4, ms: 250 });
  });

  it("formats the reading for the HUD", () => {
    expect(fpsText({ fps: 59.6, ms: 16.78 })).toBe("60 fps · 16.8 ms");
    expect(fpsText({ fps: 7.2, ms: 138.9 })).toBe("7 fps · 138.9 ms");
  });
});
