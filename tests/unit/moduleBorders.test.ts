// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-091: parts of the game that have nothing to do with each other do not import from each other. What
// two of them need lies in a neutral place, such as src/game/.
/// <reference types="node" />
import { globSync, readFileSync } from "node:fs";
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
