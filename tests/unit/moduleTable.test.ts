// SPDX-License-Identifier: GPL-3.0-or-later
// The table of the modules in docs/tech.md (B6) names every folder and every file of src, and nothing
// that is gone.
/// <reference types="node" />
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

/** The names in the first column of the table, as `car/` or `world.ts`. */
function named(document: string): string[] {
  const table = document.split("\n| Module | What it does |\n")[1]?.split("\n\n")[0] ?? "";
  return table.split("\n").flatMap((row) => row.split("|")[1]?.match(/[\w./]+(?=`)/g) ?? []);
}

it("reads the names of the first column only", () => {
  const rows = "| `a.ts`, `b/` | uses `c/` |\n| `d/` | x |\n\n| `e/` | y |";
  expect(named(`text\n| Module | What it does |\n|---|---|\n${rows}\n`)).toEqual([
    "a.ts",
    "b/",
    "d/",
  ]);
  expect(named("no table")).toEqual([]);
});

it("names every folder and every file of src once", () => {
  const src = readdirSync("src", { withFileTypes: true })
    .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
    .filter((name) => name !== "env.d.ts");
  expect(named(readFileSync("docs/tech.md", "utf8")).sort()).toEqual(src.sort());
});
