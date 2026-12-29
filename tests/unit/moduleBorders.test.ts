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

/** Parts that a player could take out of the game one by one: each has a folder of its own. */
const FEATURES = [
  ...["border", "crows", "inside", "meadow", "missions", "picnic", "plane", "pogo", "race"],
  ...["riders", "sport", "throws", "wildlife"],
];
/** What every part stands on. It knows none of them. */
const GROUND = ["cars", "character", "fx", "guard", "look", "roads"];

it("the features take nothing from each other, and the ground they stand on nothing from them", () => {
  const taken = [...FEATURES, ...GROUND, "car", "npc"].flatMap((folder) =>
    FEATURES.filter((other) => other !== folder && importers(folder, other).length > 0).map(
      (other) => `${folder} from ${other}`,
    ),
  );
  // Each of these has its reason. Before another one is added: does what both need belong in src/game/?
  expect(taken).toEqual([
    // Which part the key E belongs to at a door.
    "crows from inside",
    // Where the shops and workshops of the errands are: a type.
    "inside from missions",
    // The airplane drops the balloons.
    "throws from plane",
    // The colours of the paint shop, and how long the bus stands with open doors.
    "car from missions",
    "car from riders",
    // The passers-by who may have an errand for the player, and what falls on a passer-by: a type.
    "npc from missions",
    "npc from throws",
  ]);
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
