// SPDX-License-Identifier: GPL-3.0-or-later
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { budgetFailures, fileBytes, medianMetrics, scenarioMetrics } from "../../perf/metrics.ts";

const baseline = { calls: 100, triangles: 101, jsBytes: 120, worldBytes: 200 };

test("holds every metric to a strict ten percent growth limit", () => {
  expect(
    budgetFailures({ calls: 110, triangles: 111, jsBytes: 132, worldBytes: 220 }, baseline),
  ).toEqual([]);
  expect(
    budgetFailures({ calls: 111, triangles: 112, jsBytes: 133, worldBytes: 221 }, baseline),
  ).toEqual([
    "calls: 111 > 110",
    "triangles: 112 > 111",
    "jsBytes: 133 > 132",
    "worldBytes: 221 > 220",
  ]);
});

test("fails when a baseline metric is missing or invalid", () => {
  const damaged = { calls: 0, triangles: 101, jsBytes: 120.5 };
  expect(budgetFailures(baseline, damaged)).toEqual([
    "calls: missing or invalid baseline",
    "jsBytes: missing or invalid baseline",
    "worldBytes: missing or invalid baseline",
  ]);
});

test("counts nested on-disk files and filters bundle files by extension", () => {
  const root = mkdtempSync(join(tmpdir(), "bench-metrics-"));
  try {
    mkdirSync(join(root, "sub"));
    writeFileSync(join(root, "main.js"), "123");
    writeFileSync(join(root, "sub", "ä.js"), "😀");
    writeFileSync(join(root, "sub", "漢字.css"), "12");
    expect(fileBytes(root)).toBe(9);
    expect(fileBytes(root, ".js")).toBe(7);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("reports the per-field median of three runs", () => {
  expect(
    medianMetrics([
      { ms: 14, calls: 15 },
      { ms: 2, calls: 6 },
      { ms: 8, calls: 4 },
    ]),
  ).toEqual({ ms: 8, calls: 6 });
});

test("records both percentiles and rejects an incomplete capture", () => {
  const section = { count: 13, p50: 18, p95: 25 };
  expect(
    scenarioMetrics(
      { update: section, interval: section, calls: section, triangles: section },
      123,
    ),
  ).toEqual({
    updateP50Ms: 18,
    updateP95Ms: 25,
    intervalP50Ms: 18,
    intervalP95Ms: 25,
    calls: 18,
    triangles: 18,
    heapBytes: 123,
    intervals: 13,
  });
  expect(() => scenarioMetrics({}, 123)).toThrow("Missing profile samples: update");
  expect(() =>
    scenarioMetrics({ update: section, interval: { ...section, count: 0 } }, 123),
  ).toThrow("Missing profile samples: interval");
});
