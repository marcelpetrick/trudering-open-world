// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-091: parts of the game that have nothing to do with each other do not import from each other. What
// two of them need lies in a neutral place, such as src/game/.
/// <reference types="node" />
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

/** The files of a folder of src/ that import from another folder there, also only a type. */
const importers = (folder: string, other: string) =>
  globSync(`src/${folder}/**/*.ts`).filter((name) =>
    new RegExp(`["'](?:\\.\\./)+${other}/`).test(readFileSync(name, "utf8")),
  );

it("finds an import", () => {
  expect(importers("plane", "game")).toContain("src/plane/camera.ts");
});

it.each([
  ["car", "plane"],
  ["npc", "wildlife"],
])("%s takes nothing from %s", (folder, other) => {
  expect(importers(folder, other)).toEqual([]);
});

/** What a file loads when it runs, by all its ways: packages, and files of src/. Types load nothing. */
function loads(name: string, seen = new Set<string>()): Set<string> {
  if (seen.has(name)) return seen;
  seen.add(name);
  const code = readFileSync(name, "utf8");
  for (const [, from = ""] of code.matchAll(/^(?:import|export)(?! type)\s[^;"]*?"([^"]+)";/gm)) {
    if (from.startsWith(".")) loads(`${join(name, "..", from)}.ts`, seen);
    else seen.add(from);
  }
  return seen;
}

it("finds what a file loads, also through another file", () => {
  expect([...loads("src/car/breakThrough.ts")]).toEqual(
    expect.arrayContaining(["src/car/collision.ts", "three"]),
  );
});

it("REQ-039 the flight of a thrown car needs no three.js", () => {
  expect([...loads("src/cars/flight.ts")]).not.toContain("three");
});
