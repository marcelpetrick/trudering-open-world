// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  compareRuns,
  frameStats,
  garbagePerSecond,
  groupParts,
  quietest,
  sceneResult,
  worstFrames,
  type BenchRun,
  type FrameRow,
} from "../../perf/sceneStats.ts";

const row = (ms: number, more: Partial<FrameRow> = {}): FrameRow => ({
  frame: 0,
  ms,
  interval: 17,
  parts: { render: ms },
  calls: 100,
  triangles: 1000,
  programs: 40,
  textures: 20,
  heap: 0,
  uploads: 2,
  uploadBytes: 1024,
  uploadMs: 0,
  ...more,
});

describe("frameStats", () => {
  it("gives the mean, the percentiles, the longest frame and the shares over the limits", () => {
    const times = [...Array.from({ length: 96 }, () => 10), 17, 34, 51, 100];
    expect(frameStats(times)).toEqual({
      mean: 11.62,
      median: 10,
      p95: 10,
      p99: 51,
      longest: 100,
      over16: 4,
      over33: 3,
      over50: 2,
    });
  });

  it("does not count a frame that is just in time", () => {
    expect(frameStats([16.7, 33, 50])).toMatchObject({ over16: 66.67, over33: 33.33, over50: 0 });
  });

  it("fails without a frame", () => {
    expect(() => frameStats([])).toThrow("no frames");
  });
});

describe("garbagePerSecond", () => {
  it("adds what the heap grew and leaves out what the collector freed", () => {
    // 60 frames are a second: 3 + 2 MiB in 4 frames of 1/60 s.
    const MIB = 2 ** 20;
    expect(garbagePerSecond([0, 3 * MIB, MIB, 3 * MIB, 3 * MIB])).toBe(75);
    expect(garbagePerSecond([5])).toBe(0);
  });
});

describe("groupParts", () => {
  it("puts each part into one of the groups, and a new part into the scene update", () => {
    expect(
      groupParts({
        car: 1,
        walker: 2,
        people: 3,
        traffic: 4,
        police: 5,
        trees: 6,
        new: 7,
        render: 8,
      }),
    ).toEqual({ simulation: 3, people: 3, traffic: 4, police: 5, scene: 13, render: 8 });
  });
});

describe("worstFrames", () => {
  it("lists the longest frames first, with the parts that took the most time", () => {
    const rows = [
      row(5, { frame: 1 }),
      row(40, { frame: 2, parts: { trees: 30, render: 6, car: 3, map: 1 }, programs: 41 }),
      row(20, { frame: 3 }),
    ];
    expect(worstFrames(rows, 2)).toEqual([
      {
        frame: 2,
        ms: 40,
        parts: "trees 30, render 6, car 3",
        newPrograms: 1,
        uploadKb: 1,
        uploadMs: 0,
      },
      { frame: 3, ms: 20, parts: "render 20", newPrograms: 0, uploadKb: 1, uploadMs: 0 },
    ]);
  });
});

describe("sceneResult", () => {
  it("sums up a scene", () => {
    const rows = [
      row(10, { frame: 0, heap: 0, parts: { render: 6, trees: 4 } }),
      row(20, { frame: 1, heap: 2 ** 20, parts: { render: 20 }, programs: 43, calls: 120 }),
    ];
    const result = sceneResult(rows, [80, 60]);
    expect(result.cpu).toMatchObject({ mean: 15, longest: 20 });
    expect(result.interval).toMatchObject({ mean: 17 });
    // A part that did not run in a frame took no time in it.
    expect(result.parts).toEqual({
      render: { mean: 13, p95: 20, longest: 20 },
      trees: { mean: 2, p95: 4, longest: 4 },
    });
    expect(result.groups).toEqual({
      simulation: 0,
      people: 0,
      traffic: 0,
      police: 0,
      scene: 2,
      render: 13,
    });
    expect(result).toMatchObject({
      frames: 2,
      calls: { mean: 110, most: 120 },
      triangles: { mean: 1000, most: 1000 },
      programs: { first: 40, last: 43 },
      textures: { first: 20, last: 20 },
      uploads: { mean: 2, kbPerFrame: 1, mostKb: 1 },
      garbageMibPerSecond: 60,
      longTasks: { count: 2, longest: 80 },
    });
    expect(sceneResult(rows, []).longTasks).toEqual({ count: 0, longest: 0 });
  });
});

describe("quietest", () => {
  it("keeps the lowest time of each kind and the counts of the fastest run", () => {
    const one = sceneResult([row(10), row(90, { calls: 120 })], [90]);
    const two = sceneResult([row(20), row(30, { calls: 110 }), row(21)], [55, 60]);
    const best = quietest([one, two]);
    expect(best.cpu).toEqual({ ...two.cpu, median: 10, over16: 50, over50: 0 });
    expect(best.parts).toEqual({ render: { mean: 23.67, p95: 30, longest: 30 } });
    expect(best.groups.render).toBe(23.67);
    expect(best.longTasks).toEqual({ count: 1, longest: 60 });
    expect([best.frames, best.calls, best.worst]).toEqual([3, two.calls, two.worst]);
  });

  it("changes nothing for a single run and fails without one", () => {
    const one = sceneResult([row(10)], []);
    expect(quietest([one])).toEqual(one);
    expect(() => quietest([])).toThrow("BENCH_RUNS must be 1 or more");
  });
});

describe("compareRuns", () => {
  const run = (mean: number, settings = "cpu"): BenchRun => ({
    commit: "abc",
    version: "1",
    machine: "m",
    settings: { mode: settings },
    load: { firstPictureMs: 1000, allLoadedMs: 2000 },
    scenes: { start: sceneResult([row(mean)], []) },
  });

  it("shows before, now and the change of each scene", () => {
    const text = compareRuns(run(20), run(10));
    expect(text).toContain("| start | CPU mean (ms) | 20 | 10 | −50 % |");
    expect(text).toContain("| load | first picture (ms) | 1000 | 1000 | 0 % |");
    expect(text).not.toContain("Warning");
  });

  it("warns when the settings or the machine differ, and names a scene that is missing", () => {
    const other = { ...run(10, "gpu"), machine: "n", scenes: {} };
    const text = compareRuns(run(20), other);
    expect(text).toContain("Warning: machine differs");
    expect(text).toContain("Warning: settings differ");
    expect(text).toContain("Only in the first file: start");
    expect(compareRuns(other, run(20))).toContain("Only in the second file: start");
  });

  it("shows no share when the first value is 0", () => {
    expect(compareRuns(run(0), run(10))).toContain("| start | CPU mean (ms) | 0 | 10 | – |");
    expect(compareRuns(run(10), run(15))).toContain("| start | CPU mean (ms) | 10 | 15 | +50 % |");
  });
});
