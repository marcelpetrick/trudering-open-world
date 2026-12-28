// SPDX-License-Identifier: GPL-3.0-or-later
// Scene benchmark (REQ-073). Usage, from the repository root:
//   npm run bench:scenes -- [--gpu] [--scenes start,forest] [--runs 3] [--out file.json]
//                           [--dist folder] [--label text] [--profile] [--layers]
//                           [--query "people=200&cars=30"]
//   npm run bench:scenes -- --compare before.json now.json
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { compareRuns, type BenchRun } from "../tests/perf/sceneStats.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    gpu: { type: "boolean", default: false },
    profile: { type: "boolean", default: false },
    layers: { type: "boolean", default: false },
    compare: { type: "boolean", default: false },
    scenes: { type: "string" },
    runs: { type: "string" },
    out: { type: "string" },
    dist: { type: "string" },
    label: { type: "string" },
    query: { type: "string" },
  },
});

if (values.compare) {
  const [before, now] = positionals.map(
    (path) => JSON.parse(readFileSync(path, "utf8")) as BenchRun,
  );
  if (!before || !now) {
    console.error("Usage: npm run bench:scenes -- --compare before.json now.json");
    process.exit(1);
  }
  console.log(compareRuns(before, now));
} else {
  const settings = {
    BENCH_GPU: values.gpu ? "1" : "0",
    BENCH_PROFILE: values.profile ? "1" : "0",
    BENCH_LAYERS: values.layers ? "1" : "0",
    BENCH_SCENES: values.scenes,
    BENCH_RUNS: values.runs,
    BENCH_OUT: values.out,
    BENCH_DIST: values.dist,
    BENCH_LABEL: values.label,
    BENCH_QUERY: values.query,
  };
  const given = Object.entries(settings).filter(([, value]) => value !== undefined);
  execFileSync("npx", ["playwright", "test", "-c", "tests/perf/scenes.config.ts"], {
    stdio: "inherit",
    env: { ...process.env, ...Object.fromEntries(given) },
  });
}
