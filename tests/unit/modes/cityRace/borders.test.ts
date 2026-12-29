// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the rules of the race run without a page and without a picture, and load when they are needed.
/// <reference types="node" />
import { globSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (name: string) => readFileSync(name, "utf8");
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
/** What a file loads when it runs; types load nothing. */
const loads = (name: string) =>
  [...read(name).matchAll(/^(?:import|export)(?! type)\s(?:[^;"]*? from )?"([^"]+)";/gm)].map(
    ([, from]) => from as string,
  );

it("finds what a file loads", () => {
  expect(loads("src/modes/cityRace/race.ts")).toEqual(["./crossing"]);
  expect(loads("src/race/open.ts")).toEqual(expect.arrayContaining(["three", "./race.css"]));
});

it("loads only its own files, and names no page", () => {
  // The view and the start of a new race have files of their own, which know the page.
  const pure = [
    "bestTimes",
    "course",
    "crossing",
    "events",
    "garagePlace",
    "name",
    "race",
    "rules",
    "time",
  ];
  for (const name of pure.map((file) => `src/modes/cityRace/${file}.ts`)) {
    for (const from of loads(name)) expect(from, name).toMatch(/^\.\/\w+$/);
    expect(withoutComments(read(name)), name).not.toMatch(/\b(?:document|window|localStorage)\b/);
  }
});

it("is no part of the code of the start", () => {
  const others = globSync("src/**/*.ts").filter((name) => !name.startsWith("src/modes/"));
  expect(others.length).toBeGreaterThan(100);
  expect(
    others.filter((name) => loads(name).some((from) => from.includes("modes/cityRace/"))),
  ).toEqual([]);
});
