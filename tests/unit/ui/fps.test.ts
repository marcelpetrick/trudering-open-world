// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-029, REQ-072: frames per second over the last second, and the longest frame of each tenth of a
// second over the last 10 s.
import { describe, expect, it, test } from "vitest";
import {
  FPS_WINDOW_MS,
  HISTORY_SLICES,
  HISTORY_SLICE_MS,
  createFpsMeter,
} from "../../../src/ui/fps";

/** Frames at these times; returns the meter. */
function run(times: readonly number[]) {
  const meter = createFpsMeter();
  for (const now of times) meter.frame(now);
  return meter;
}

/** The last slices of the history, the newest last. */
const newest = (meter: ReturnType<typeof createFpsMeter>, count: number) =>
  meter.history().slice(-count);

describe("fps meter (REQ-029)", () => {
  it("reports once per second", () => {
    expect(FPS_WINDOW_MS).toBe(1000);
    const meter = createFpsMeter();
    expect(meter.frame(0)).toBeUndefined();
    expect(meter.frame(500)).toBeUndefined();
    expect(meter.frame(999)).toBeUndefined();
    expect(meter.frame(1000)).toEqual({ fps: 3, ms: 1000 / 3 });
  });

  it("counts all frames of each second", () => {
    const meter = createFpsMeter();
    meter.frame(0);
    let reading;
    for (let i = 1; i <= 60; i++) reading = meter.frame((i * 1000) / 60) ?? reading;
    expect(reading?.fps).toBeCloseTo(60, 6);
    expect(reading?.ms).toBeCloseTo(1000 / 60, 6);
  });

  it("starts a new window after each reading", () => {
    const meter = createFpsMeter();
    meter.frame(0);
    expect(meter.frame(1000)).toEqual({ fps: 1, ms: 1000 });
    expect(meter.frame(1500)).toBeUndefined();
    expect(meter.frame(2000)).toEqual({ fps: 2, ms: 500 });
  });
});

describe("the history of the frame times (REQ-072)", () => {
  it("covers 10 s in slices of a tenth of a second", () => {
    expect([HISTORY_SLICES, HISTORY_SLICE_MS]).toEqual([100, 100]);
    expect(createFpsMeter().history()).toEqual(Array<number>(100).fill(0));
  });

  it("keeps the longest frame of each slice, never a mean", () => {
    // Slice 0: 10 ms; slice 1: 100 ms, 20 ms and 70 ms.
    const meter = run([0, 10, 110, 130, 200 - 1]);
    expect(newest(meter, 3)).toEqual([0, 10, 100]);
  });

  it("shows a long frame in every slice that it lasted", () => {
    const meter = run([0, 50, 400]);
    expect(newest(meter, 6)).toEqual([0, 50, 350, 350, 350, 350]);
  });

  it("forgets what is older than 10 s", () => {
    const meter = run([0, 90]);
    meter.frame(10_090);
    // The new frame covers the whole 10 s: the 90 ms frame is gone.
    expect(meter.history()).toEqual(Array<number>(100).fill(10_000));
    meter.frame(10_100);
    meter.frame(10_110);
    expect(newest(meter, 2)).toEqual([10_000, 10]);
  });

  it("empties a slice that is used again", () => {
    const meter = createFpsMeter();
    for (let now = 0; now <= 20_000; now += 50) meter.frame(now);
    meter.frame(20_100);
    expect(meter.history()).toEqual([...Array<number>(99).fill(50), 100]);
  });

  // The browser test repair_fps.spec.ts checks that the box is drawn only once per second.
  it("counts a frame in far less than 0.1 ms", () => {
    const meter = createFpsMeter();
    const frames = 100_000;
    const start = performance.now();
    for (let frame = 0; frame < frames; frame++) meter.frame(frame * 16.7);
    expect((performance.now() - start) / frames).toBeLessThan(0.1);
  });

  it("does not count the time of a hidden page as a frame", () => {
    const meter = run([0, 20, 40]);
    meter.pause(0);
    expect(meter.frame(5000)).toBeUndefined();
    expect(Math.max(...meter.history())).toBe(20);
    // The hidden time stays empty, and the next second starts with the next frame.
    expect(newest(meter, 2)).toEqual([0, 0]);
    meter.frame(5010);
    expect(newest(meter, 2)).toEqual([0, 10]);
    expect(meter.frame(6000)).toEqual({ fps: 2, ms: 500 });
  });
});

test("REQ-072 a frame with a time from before the end of the pause does not start the count", () => {
  const meter = createFpsMeter();
  meter.frame(100);
  meter.pause(5100);
  // After a long stop the browser can give the next frame a time from the start of that stop.
  meter.frame(116);
  meter.frame(5110);
  meter.frame(5130);
  expect(Math.max(...meter.history())).toBe(20);
});
