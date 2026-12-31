// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-091: parts of the game that have nothing to do with each other do not import from each other. What
// two of them need lies in a neutral place, such as src/game/.
/// <reference types="node" />
import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FORBIDDEN, KEY_NAMES, NAMES_KEYS, READS_KEYS } from "./borders";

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
const fileOf = (path: string) =>
  [`${path}.ts`, `${path}/index.ts`, path].find(
    (name) => existsSync(name) && statSync(name).isFile(),
  ) ?? path;
function loads(name: string, seen = new Set<string>()): Set<string> {
  if (seen.has(name)) return seen;
  seen.add(name);
  if (!name.endsWith(".ts")) return seen;
  const code = readFileSync(name, "utf8");
  for (const [, from = ""] of code.matchAll(/^(?:import|export)(?! type)\s[^;"]*?"([^"]+)";/gm)) {
    // A style sheet loads no code.
    if (from.endsWith(".css")) continue;
    if (from.startsWith(".")) loads(fileOf(join(name, "..", from)), seen);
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

describe("REQ-073 the start code", () => {
  const start = loads("src/main.ts");

  it("has what the first picture shows", () => {
    for (const name of [
      "src/car/model.ts",
      "src/car/tank.ts",
      "src/ui/minimap.ts",
      "src/npc/index.ts",
    ])
      expect(start).toContain(name);
  });

  it.each([
    ["the buggy and the tank", ["car/buggy", "car/tankModel", "car/turret", "car/vehicles"]],
    ["the big map and the way to the goal", ["ui/maps", "ui/bigMap", "map/network", "map/labels"]],
    ["the shader of the menu's vehicles in the traffic", ["cars/menuMaterial", "car/streetModels"]],
    ["the search for a free place and the drive of a called car", ["game/places", "game/call"]],
    ["what that search needs", ["game/parking", "game/freePlace", "game/keepOff"]],
    ["the model of the picnic", ["picnic/model"]],
    [
      "the police cars that drive",
      ["police/squad", "police/drive", "police/detour", "police/ahead"],
    ],
    ["the profiling run", ["perf/frameProfile", "perf/layers", "perf/profileHooks"]],
  ])("leaves out %s", (_, late) => {
    const files = late.map((name) => `src/${name}.ts`);
    expect(files.filter((name) => !existsSync(name))).toEqual([]);
    expect(files.filter((name) => start.has(name))).toEqual([]);
  });
});

/** The files of src/ whose text has something. */
const having = (what: RegExp, files = globSync("src/**/*.ts")) =>
  files.filter((name) => what.test(readFileSync(name, "utf8"))).sort();

describe("REQ-104 the borders of the layers", () => {
  it.each(FORBIDDEN)("%s takes nothing from %j", (folder, others) => {
    expect(others.filter((other) => importers(folder, other).length > 0)).toEqual([]);
  });

  it("a mode draws only in its view files, and no part takes anything from main.ts", () => {
    const rules = globSync("src/modes/**/*.ts").filter((name) => !/\bview(\/|\.ts$)/.test(name));
    expect(rules).toContain("src/modes/rules.ts");
    expect(rules.filter((name) => loads(name).has("three"))).toEqual([]);
    expect(having(/from "(\.\.?\/)+main"/)).toEqual([]);
  });

  it("nobody outside src/modes knows a mode by its name or a player by their number", () => {
    const outside = globSync("src/**/*.ts").filter((name) => !name.startsWith("src/modes/"));
    expect(having(/city.?race/i, outside)).toEqual([]);
    expect(having(/\bid [!=]== \d/, outside)).toEqual([]);
  });

  it("main.ts gets no longer; each task that splits it lowers the number, 600 at the end", () => {
    const lines = readFileSync("src/main.ts", "utf8").trimEnd().split("\n").length;
    expect(lines).toBeLessThanOrEqual(1460);
  });

  it("these parts know one player still; the list only gets shorter", () => {
    expect(having(/\bsoloPlayer\(/)).toEqual([
      "src/city/garage/open.ts",
      "src/game/honk.ts",
      "src/look/fitPicture.ts",
      "src/npc/governor.ts",
      "src/police/checks/feature.ts",
      "src/police/quizScene.ts",
      "src/race/open.ts",
      "src/riders/open.ts",
      "src/throws/scene.ts",
      "src/ui/subtitlesOpen.ts",
    ]);
    expect(having(/\bsoloView\(/)).toEqual([
      "src/look/fitPicture.ts",
      "src/race/open.ts",
      "src/ui/subtitlesOpen.ts",
    ]);
  });

  it("only src/input knows the keys, but for the files that the table names", () => {
    const outside = globSync("src/**/*.ts").filter((name) => !name.startsWith("src/input/"));
    const names = new RegExp(`["'](${KEY_NAMES.source.slice(1, -1)})["']`);
    expect(having(names, outside)).toEqual(NAMES_KEYS);
    // `event.code`, and `{ code }` taken out of an event.
    const reads =
      /\b(event|key)\.(code|key)\b|\bcode\b[^{}()]*\}(: Pick<KeyboardEvent|\) =>| of | = event\b)/;
    expect(having(reads, outside)).toEqual(READS_KEYS);
  });
});
