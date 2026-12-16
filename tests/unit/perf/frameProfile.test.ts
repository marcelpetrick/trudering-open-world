// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createFrameProfile, percentile } from "../../../src/perf/frameProfile";

describe("percentile", () => {
  it("returns the nearest-rank value of sorted samples", () => {
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(sorted, 0.5)).toBe(5);
    expect(percentile(sorted, 0.95)).toBe(10);
    expect(percentile(sorted, 0.1)).toBe(1);
    expect(percentile(sorted, 0)).toBe(1);
  });

  it("returns 0 for no samples", () => {
    expect(percentile([], 0.5)).toBe(0);
  });
});

describe("createFrameProfile", () => {
  /** A clock that advances by the given steps, one per call. */
  function clock(...readings: number[]) {
    let call = 0;
    return () => readings[call++] ?? Number.NaN;
  }

  it("times each section between begin and end", () => {
    const profile = createFrameProfile(clock(10, 12, 20, 25, 30, 31));
    profile.begin("car");
    profile.end("car");
    profile.begin("render");
    profile.end("render");
    profile.begin("car");
    profile.end("car");
    expect(profile.summary()).toEqual({
      car: { count: 2, mean: 1.5, p50: 1, p95: 2, max: 2, total: 3 },
      render: { count: 1, mean: 5, p50: 5, p95: 5, max: 5, total: 5 },
    });
  });

  it("ignores an end without a begin", () => {
    const profile = createFrameProfile(clock(5));
    profile.end("npc");
    expect(profile.summary()).toEqual({});
  });

  it("adds a measured duration directly", () => {
    const profile = createFrameProfile(clock());
    profile.add("interval", 16);
    profile.add("interval", 18);
    expect(profile.summary()["interval"]).toEqual({
      count: 2,
      mean: 17,
      p50: 16,
      p95: 18,
      max: 18,
      total: 34,
    });
  });

  it("keeps only the newest samples of a section once it is full", () => {
    const profile = createFrameProfile(clock(), 3);
    for (const ms of [100, 1, 2, 3]) profile.add("frame", ms);
    expect(profile.summary()["frame"]).toEqual({
      count: 3,
      mean: 2,
      p50: 2,
      p95: 3,
      max: 3,
      total: 6,
    });
  });

  it("counts events and forgets everything on reset", () => {
    const profile = createFrameProfile(clock(1, 2));
    profile.count("skipped");
    profile.count("skipped");
    profile.begin("cats");
    profile.end("cats");
    expect(profile.counts()).toEqual({ skipped: 2 });
    profile.reset();
    expect(profile.summary()).toEqual({});
    expect(profile.counts()).toEqual({});
  });
});
