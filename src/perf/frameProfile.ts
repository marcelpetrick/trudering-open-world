// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Frame-time split for the profiling run (M11, REQ-001). The game creates it only with
 * `?profile` in the URL; tests/perf/profile.spec.ts reads the summary per pose.
 */

export interface SectionStats {
  count: number;
  mean: number;
  p50: number;
  p95: number;
  max: number;
  total: number;
}

/** Nearest-rank percentile (share 0 to 1) of ascending samples; 0 without samples. */
export function percentile(sorted: readonly number[], share: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] as number;
}

function stats(samples: readonly number[]): SectionStats {
  const sorted = [...samples].sort((a, b) => a - b);
  const total = sorted.reduce((sum, ms) => sum + ms, 0);
  return {
    count: sorted.length,
    mean: total / sorted.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted.at(-1) as number,
    total,
  };
}

/**
 * Durations per named section in ms, from `now` (performance.now in the game). Each section
 * keeps its newest `capacity` samples.
 */
export function createFrameProfile(now: () => number, capacity = 4096) {
  const samples = new Map<string, { values: number[]; next: number }>();
  /** The open sections, the innermost last, and the time that sections inside them took. */
  const open: { section: string; start: number; inside: number }[] = [];
  let own: Record<string, number> = {};
  const events = new Map<string, number>();

  function add(section: string, ms: number) {
    const entry = samples.get(section) ?? { values: [], next: 0 };
    samples.set(section, entry);
    if (entry.values.length < capacity) entry.values.push(ms);
    else entry.values[entry.next] = ms;
    entry.next = (entry.next + 1) % capacity;
  }

  return {
    begin(section: string) {
      open.push({ section, start: now(), inside: 0 });
    },
    end(section: string) {
      const index = open.findLastIndex((one) => one.section === section);
      if (index < 0) return;
      const { start, inside } = open[index] as (typeof open)[number];
      // A section inside it that never ended is dropped.
      open.length = index;
      const ms = now() - start;
      add(section, ms);
      own[section] = (own[section] ?? 0) + ms - inside;
      const outer = open.at(-1);
      if (outer) outer.inside += ms;
    },
    add,
    /**
     * The time of each section since the last call, without that of the sections inside it. Called
     * once per frame, the values of a frame add up (tests/perf/scenes.spec.ts).
     */
    row(): Record<string, number> {
      const row = own;
      own = {};
      return row;
    },
    /** Counts an event, such as a frame skipped while the GPU is busy. */
    count(event: string) {
      events.set(event, (events.get(event) ?? 0) + 1);
    },
    summary(): Record<string, SectionStats> {
      return Object.fromEntries([...samples].map(([name, { values }]) => [name, stats(values)]));
    },
    counts(): Record<string, number> {
      return Object.fromEntries(events);
    },
    reset() {
      samples.clear();
      open.length = 0;
      own = {};
      events.clear();
    },
  };
}

export type FrameProfile = ReturnType<typeof createFrameProfile>;
/** What a module needs to time its parts. */
export type Probe = Pick<FrameProfile, "begin" | "end">;
