// SPDX-License-Identifier: GPL-3.0-or-later
// The recorded runs (REQ-104). Usage, from the repository root:
//   npm run recorded                    all runs, compared with the stored texts
//   npm run recorded -- walk drive      only these
//   npm run recorded -- --write [walk]  stores the texts anew
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { write: { type: "boolean", default: false } },
});
execFileSync("npx", ["playwright", "test", "-c", "tests/perf/recorded.config.ts"], {
  stdio: "inherit",
  env: {
    ...process.env,
    RECORDED_WRITE: values.write ? "1" : "0",
    ...(positionals.length > 0 && { RECORDED_RUNS: positionals.join(",") }),
  },
});
