// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  HOUSE_TEXTURES,
  houseTextures,
  lookTextureCredits,
  lookTextures,
} from "../../../src/look/credits";
import { ROOF_SURFACE, WALL_SURFACES } from "../../../src/look/surfaces";

const files = (folder: string) =>
  readdirSync(new URL(`../../../web/public/${folder}`, import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map(({ name }) => folder + name)
    .toSorted();

it("credits the author, licence and page of every shipped look texture", () => {
  expect(Object.values(lookTextures).map(({ path, text }) => [path, text])).toEqual([
    ["textures/asphalt.webp", "Rob Tuytel"],
    ["textures/grass.webp", "Charlotte Baglioni"],
    ["textures/forest-floor.webp", "eye-candy.xyz"],
  ]);
  expect(Object.entries(houseTextures).map(([name, { what, text }]) => [name, what, text])).toEqual(
    [
      ["plaster-smooth", "Beige Wall 001", "Dimitrios Savva, Rico Cilliers"],
      ["plaster-rough", "Beige Wall 002", "Dimitrios Savva, Rico Cilliers"],
      ["brick", "Red Bricks 04", "Rob Tuytel"],
      ["clinker", "Factory Brick", "Rob Tuytel"],
      ["wood", "Brown Planks 05", "Rob Tuytel"],
      ["plinth", "Plaster Grey 04", "Rob Tuytel"],
      ["roof-tiles", "Grey Roof 01", "Rob Tuytel"],
    ],
  );
  expect(lookTextureCredits).toHaveLength(10);
  for (const { licence, url } of lookTextureCredits) {
    expect(licence).toBe("CC0");
    expect(url).toMatch(/^https:\/\/polyhaven\.com\/a\/[a-z0-9_]+$/);
  }
});

it("ships whole WebP files, the house images within 1.5 MB together", () => {
  const read = (path: string) =>
    readFileSync(new URL(`../../../web/public/${path}`, import.meta.url));
  const houses = files(HOUSE_TEXTURES).map(read);
  const ground = files("textures/").map(read);
  for (const file of [...houses, ...ground]) {
    expect(file.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(file.subarray(8, 12).toString("ascii")).toBe("WEBP");
    expect(file.readUInt32LE(4) + 8).toBe(file.length);
    expect(file.length).toBeLessThan(400_000);
  }
  expect(houses.reduce((sum, { length }) => sum + length, 0)).toBeLessThan(1_500_000);
});

it("ships a colour and a relief image for every finish, and no texture that nothing uses", () => {
  const names = [...WALL_SURFACES, ROOF_SURFACE];
  expect(Object.keys(houseTextures).toSorted()).toEqual(names.toSorted());
  expect(files(HOUSE_TEXTURES)).toEqual(
    names
      .flatMap((name) => [`${name}.webp`, `${name}-normal.webp`])
      .map((name) => HOUSE_TEXTURES + name)
      .toSorted(),
  );
  expect(files("textures/")).toEqual(
    Object.values(lookTextures)
      .map(({ path }) => path)
      .toSorted(),
  );
});
