// SPDX-License-Identifier: GPL-3.0-or-later
import { globSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export interface Budget {
  calls: number;
  triangles: number;
  /** The code that loads at the start, see codeBytes. */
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

/**
 * REQ-104: the most bytes of the code that loads at the start. It had 1,593,228 in v0.40.0. The tank
 * garage (REQ-105) added 3,189, the menu vehicles in the traffic (REQ-103) 16,665 and the own keys (REQ-106) 4,618.
 * All tasks of the race together may add 3 KB: the race itself loads later.
 * docs/perf.md says how to raise it.
 */
export const START_JS_LIMIT = 1_593_228 + 3_189 + 16_665 + 4_618 + 3 * 1024;

/** The most bytes of one part of the code that loads later, for example the rooms. */
export const LATER_JS_LIMIT = 200_000;

/**
 * The bytes of the built code: what the page loads at the start, and each part that loads later.
 * The start is the script of index.html, all files it imports statically, and the workers.
 */
export function codeBytes(dist: string): { start: number; later: Record<string, number> } {
  const assets = join(dist, "assets");
  const names = globSync("*.js", { cwd: assets });
  const page = readFileSync(join(dist, "index.html"), "utf8");
  const atStart = new Set([...page.matchAll(/assets\/([\w.-]+\.js)/g)].map((m) => m[1] ?? ""));
  if (atStart.size === 0) throw new Error("No script in index.html");
  for (const name of names) if (name.includes("Worker-")) atStart.add(name);
  // The set grows while the loop runs, so the imports of an import count too.
  for (const name of atStart) {
    const code = readFileSync(join(assets, name), "utf8");
    for (const [, found = ""] of code.matchAll(/(?:from|import)\s*["']\.\/([\w.-]+\.js)["']/g)) {
      atStart.add(found);
    }
  }
  const size = (name: string) => statSync(join(assets, name)).size;
  return {
    start: [...atStart].reduce((sum, name) => sum + size(name), 0),
    later: Object.fromEntries(
      names.filter((name) => !atStart.has(name)).map((name) => [name, size(name)]),
    ),
  };
}

export function laterFailures(later: Readonly<Record<string, number>>): string[] {
  return Object.entries(later).flatMap(([name, bytes]) =>
    bytes > LATER_JS_LIMIT ? [`${name}: ${bytes} > ${LATER_JS_LIMIT}`] : [],
  );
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
