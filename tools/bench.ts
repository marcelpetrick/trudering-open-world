// SPDX-License-Identifier: GPL-3.0-or-later
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const update = args.length === 1 && args[0] === "--update-baseline";
if (args.length && !update) {
  console.error("Usage: npm run bench [-- --update-baseline]");
  process.exit(1);
}

execFileSync("npm", ["run", "build"], { stdio: "inherit" });
execFileSync(
  "npx",
  [
    "playwright",
    "test",
    "-c",
    "tests/perf/bench.config.ts",
    update ? "budget.spec.ts" : "bench.spec.ts",
  ],
  {
    stdio: "inherit",
    env: { ...process.env, BENCH_UPDATE: update ? "1" : "0" },
  },
);
