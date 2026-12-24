// SPDX-License-Identifier: GPL-3.0-or-later
// The numbers of the scene benchmark (REQ-073): pure functions, unit-tested.
import { percentile } from "../../src/perf/frameProfile.ts";

/** What the page records for each frame (pageDriver.ts). Times are in ms. */
export interface FrameRow {
  readonly frame: number;
  /** Main-thread time of the whole frame. */
  readonly ms: number;
  /** Time since the last frame began. */
  readonly interval: number;
  /** Time of each part without that of the parts inside it (row in src/perf/frameProfile.ts). */
  readonly parts: Readonly<Record<string, number>>;
  readonly calls: number;
  readonly triangles: number;
  readonly programs: number;
  readonly textures: number;
  /** Bytes in use on the JavaScript heap after the frame. */
  readonly heap: number;
  /** Buffers and images sent to the graphics card, their size and the time of these calls. */
  readonly uploads: number;
  readonly uploadBytes: number;
  readonly uploadMs: number;
}

export interface FrameStats {
  readonly mean: number;
  readonly median: number;
  readonly p95: number;
  readonly p99: number;
  readonly longest: number;
  /** Share of the frames over 16.7, 33 and 50 ms, in percent. */
  readonly over16: number;
  readonly over33: number;
  readonly over50: number;
}

const FRAMES_PER_SECOND = 60;
const KIB = 1024;
const MIB = 1024 * KIB;
const round = (value: number) => Math.round(value * 100) / 100;
const meanOf = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const ascending = (values: readonly number[]) => [...values].sort((a, b) => a - b);
const mostOf = (values: readonly number[]) => values.reduce((a, b) => Math.max(a, b), 0);

export function frameStats(times: readonly number[]): FrameStats {
  if (times.length === 0) throw new Error("The scene has no frames.");
  const sorted = ascending(times);
  const over = (limit: number) =>
    round((100 * times.filter((ms) => ms > limit).length) / times.length);
  return {
    mean: round(meanOf(times)),
    median: round(percentile(sorted, 0.5)),
    p95: round(percentile(sorted, 0.95)),
    p99: round(percentile(sorted, 0.99)),
    longest: round(percentile(sorted, 1)),
    over16: over(16.7),
    over33: over(33),
    over50: over(50),
  };
}

/** MiB of new objects per second of play. A drop of the heap is the work of the collector. */
export function garbagePerSecond(heap: readonly number[]): number {
  if (heap.length < 2) return 0;
  let grown = 0;
  for (let i = 1; i < heap.length; i++) {
    grown += Math.max(0, (heap[i] as number) - (heap[i - 1] as number));
  }
  return round((grown / MIB / (heap.length - 1)) * FRAMES_PER_SECOND);
}

const GROUP_OF: Readonly<Record<string, keyof PartGroups>> = {
  update: "simulation",
  car: "simulation",
  breakables: "simulation",
  walker: "simulation",
  cats: "simulation",
  people: "people",
  spawn: "people",
  npc: "traffic",
  traffic: "traffic",
  police: "police",
  render: "render",
};

/** The six parts of a frame. The scene update is all that is in no other group. */
export interface PartGroups {
  simulation: number;
  people: number;
  traffic: number;
  police: number;
  scene: number;
  render: number;
}

export function groupParts(parts: Readonly<Record<string, number>>): PartGroups {
  const groups = { simulation: 0, people: 0, traffic: 0, police: 0, scene: 0, render: 0 };
  for (const [part, ms] of Object.entries(parts)) groups[GROUP_OF[part] ?? "scene"] += ms;
  for (const name of Object.keys(groups) as (keyof PartGroups)[])
    groups[name] = round(groups[name]);
  return groups;
}

/** The longest frames and what they were busy with. */
export function worstFrames(rows: readonly FrameRow[], count: number) {
  return rows
    .map((row, index) => ({
      row,
      newPrograms: Math.max(0, row.programs - (rows[index - 1] ?? row).programs),
    }))
    .sort((a, b) => b.row.ms - a.row.ms)
    .slice(0, count)
    .map(({ row, newPrograms }) => ({
      frame: row.frame,
      ms: round(row.ms),
      parts: Object.entries(row.parts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([part, ms]) => `${part} ${round(ms)}`)
        .join(", "),
      newPrograms,
      uploadKb: Math.round(row.uploadBytes / KIB),
      uploadMs: round(row.uploadMs),
    }));
}

export type SceneResult = ReturnType<typeof sceneResult>;

export function sceneResult(rows: readonly FrameRow[], longTasks: readonly number[]) {
  const names = [...new Set(rows.flatMap(({ parts }) => Object.keys(parts)))].sort();
  const parts = Object.fromEntries(
    names.map((name) => {
      const times = rows.map((row) => row.parts[name] ?? 0);
      const sorted = ascending(times);
      return [
        name,
        {
          mean: round(meanOf(times)),
          p95: round(percentile(sorted, 0.95)),
          longest: round(percentile(sorted, 1)),
        },
      ];
    }),
  );
  const count = (name: "calls" | "triangles") => {
    const values = rows.map((row) => row[name]);
    return { mean: Math.round(meanOf(values)), most: mostOf(values) };
  };
  const [first, last] = [rows[0], rows.at(-1)] as [FrameRow, FrameRow];
  return {
    frames: rows.length,
    cpu: frameStats(rows.map(({ ms }) => ms)),
    interval: frameStats(rows.map(({ interval }) => interval)),
    groups: groupParts(
      Object.fromEntries(
        names.map((name) => [name, meanOf(rows.map((row) => row.parts[name] ?? 0))]),
      ),
    ),
    parts,
    calls: count("calls"),
    triangles: count("triangles"),
    programs: { first: first.programs, last: last.programs },
    textures: { first: first.textures, last: last.textures },
    uploads: {
      mean: round(meanOf(rows.map(({ uploads }) => uploads))),
      kbPerFrame: round(meanOf(rows.map(({ uploadBytes }) => uploadBytes)) / KIB),
      mostKb: Math.round(mostOf(rows.map(({ uploadBytes }) => uploadBytes)) / KIB),
    },
    garbageMibPerSecond: garbagePerSecond(rows.map(({ heap }) => heap)),
    longTasks: { count: longTasks.length, longest: Math.round(mostOf(longTasks)) },
    worst: worstFrames(rows, 12),
  };
}

/** The lowest value of each number over records of the same shape. */
function lowest<T>(values: readonly T[]): T {
  const [first] = values;
  if (typeof first === "number") return Math.min(...(values as readonly number[])) as T;
  const all = values as readonly Readonly<Record<string, unknown>>[];
  const names = [...new Set(all.flatMap((value) => Object.keys(value)))];
  return Object.fromEntries(
    names.map((name) => [name, lowest(all.flatMap((value) => value[name] ?? []))]),
  ) as T;
}

/**
 * One result from several runs of a scene. Other work on the machine only adds time, so the lowest
 * value of each time is the one to keep. The counts and the longest frames are those of the run
 * with the lowest mean.
 */
export function quietest(results: readonly SceneResult[]): SceneResult {
  const [fastest] = [...results].sort((a, b) => a.cpu.mean - b.cpu.mean);
  if (!fastest) throw new Error("BENCH_RUNS must be 1 or more");
  return {
    ...fastest,
    cpu: lowest(results.map(({ cpu }) => cpu)),
    interval: lowest(results.map(({ interval }) => interval)),
    groups: lowest(results.map(({ groups }) => groups)),
    parts: lowest(results.map(({ parts }) => parts)),
    longTasks: lowest(results.map(({ longTasks }) => longTasks)),
  };
}

export interface BenchRun {
  readonly commit: string;
  readonly version: string;
  readonly machine: string;
  readonly settings: Readonly<Record<string, string | number | boolean>>;
  readonly load: { readonly firstPictureMs: number; readonly allLoadedMs: number };
  readonly scenes: Readonly<Record<string, SceneResult>>;
}

function metricsOf(scene: SceneResult, gpu: boolean): Readonly<Record<string, number>> {
  const { cpu, interval, groups } = scene;
  return {
    "CPU mean (ms)": cpu.mean,
    "CPU median (ms)": cpu.median,
    "CPU p95 (ms)": cpu.p95,
    "CPU p99 (ms)": cpu.p99,
    "CPU longest (ms)": cpu.longest,
    "over 16.7 ms (%)": cpu.over16,
    "over 33 ms (%)": cpu.over33,
    "over 50 ms (%)": cpu.over50,
    // Without a graphics card nothing is drawn, so the time between frames says nothing.
    ...(gpu && {
      "interval mean (ms)": interval.mean,
      "interval p95 (ms)": interval.p95,
      "interval p99 (ms)": interval.p99,
      "interval longest (ms)": interval.longest,
      "interval over 16.7 ms (%)": interval.over16,
      "interval over 33 ms (%)": interval.over33,
    }),
    "simulation (ms)": groups.simulation,
    "people (ms)": groups.people,
    "traffic (ms)": groups.traffic,
    "police (ms)": groups.police,
    "scene update (ms)": groups.scene,
    "render call (ms)": groups.render,
    "draw calls": scene.calls.mean,
    "draw calls, most": scene.calls.most,
    triangles: scene.triangles.mean,
    "programs at the end": scene.programs.last,
    "new programs in play": scene.programs.last - scene.programs.first,
    "textures at the end": scene.textures.last,
    "uploads per frame": scene.uploads.mean,
    "upload per frame (KiB)": scene.uploads.kbPerFrame,
    "upload, most in a frame (KiB)": scene.uploads.mostKb,
    "garbage (MiB/s)": scene.garbageMibPerSecond,
    "long tasks": scene.longTasks.count,
  };
}

function change(before: number, now: number): string {
  if (before === 0) return now === 0 ? "0 %" : "–";
  const share = Math.round((100 * (now - before)) / before);
  return `${share > 0 ? "+" : share < 0 ? "−" : ""}${Math.abs(share)} %`;
}

/** Two runs as a Markdown table, with a warning when they cannot be compared. */
export function compareRuns(before: BenchRun, now: BenchRun): string {
  const lines = [
    `Before: ${before.version} (${before.commit}). Now: ${now.version} (${now.commit}).`,
    "",
  ];
  if (before.machine !== now.machine) {
    lines.push(`Warning: machine differs: ${before.machine} / ${now.machine}`);
  }
  const [a, b] = [JSON.stringify(before.settings), JSON.stringify(now.settings)];
  if (a !== b) lines.push(`Warning: settings differ: ${a} / ${b}`);
  const only = (one: BenchRun, other: BenchRun) =>
    Object.keys(one.scenes).filter((name) => !(name in other.scenes));
  if (only(before, now).length)
    lines.push(`Only in the first file: ${only(before, now).join(", ")}`);
  if (only(now, before).length)
    lines.push(`Only in the second file: ${only(now, before).join(", ")}`);
  lines.push("", "| Scene | Value | Before | Now | Change |", "|---|---|---:|---:|---:|");
  const add = (scene: string, name: string, x: number, y: number) =>
    lines.push(`| ${scene} | ${name} | ${x} | ${y} | ${change(x, y)} |`);
  add("load", "first picture (ms)", before.load.firstPictureMs, now.load.firstPictureMs);
  add("load", "all loaded (ms)", before.load.allLoadedMs, now.load.allLoadedMs);
  const gpu = before.settings.mode === "gpu" && now.settings.mode === "gpu";
  for (const [name, scene] of Object.entries(before.scenes)) {
    const other = now.scenes[name];
    if (!other) continue;
    const values = metricsOf(other, gpu);
    for (const [metric, value] of Object.entries(metricsOf(scene, gpu))) {
      add(name, metric, value, values[metric] as number);
    }
  }
  return lines.join("\n");
}
