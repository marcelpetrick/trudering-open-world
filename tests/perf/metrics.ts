// SPDX-License-Identifier: GPL-3.0-or-later
import { globSync, statSync } from "node:fs";
import { join } from "node:path";

export interface Budget {
  calls: number;
  triangles: number;
  jsBytes: number;
  worldBytes: number;
}

export function budgetFailures(actual: Budget, baseline: Partial<Budget>): string[] {
  return (Object.keys(actual) as (keyof Budget)[]).flatMap((key) => {
    const value = baseline[key];
    if (value === undefined || !Number.isSafeInteger(value) || value <= 0) {
      return [`${key}: missing or invalid baseline`];
    }
    const limit = Math.floor((value * 11) / 10);
    return actual[key] > limit ? [`${key}: ${actual[key]} > ${limit}`] : [];
  });
}

export function fileBytes(root: string, suffix = ""): number {
  return globSync("**/*", { cwd: root, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
    .reduce((sum, entry) => sum + statSync(join(entry.parentPath, entry.name)).size, 0);
}

export function medianMetrics<K extends string>(
  runs: readonly [Record<K, number>, Record<K, number>, Record<K, number>],
): Record<K, number> {
  const keys = Object.keys(runs[0]) as K[];
  return Object.fromEntries(
    keys.map((key) => [key, runs.map((run) => run[key]).sort((a, b) => a - b)[1]]),
  ) as Record<K, number>;
}

interface Sample {
  count: number;
  p50: number;
  p95: number;
}

export function scenarioMetrics(sections: Readonly<Record<string, Sample>>, heapBytes: number) {
  function read(name: string) {
    const sample = sections[name];
    if (!sample || sample.count < 1) throw new Error(`Missing profile samples: ${name}`);
    return sample;
  }
  const update = read("update");
  const interval = read("interval");
  return {
    updateP50Ms: update.p50,
    updateP95Ms: update.p95,
    intervalP50Ms: interval.p50,
    intervalP95Ms: interval.p95,
    calls: read("calls").p50,
    triangles: read("triangles").p50,
    heapBytes,
    intervals: interval.count,
  };
}
