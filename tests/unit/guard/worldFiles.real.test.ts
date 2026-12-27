// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: each file of the shipped world, missing, cut short and full of nonsense.
import { describe, expect, it, vi } from "vitest";
import { NeededFileError } from "../../../src/guard/files";
import { readCollision, readManifest, readTerrain, readTrees } from "../../../src/guard/worldFiles";
import { parseTrees } from "../../../src/game/trees";
import { parsePlacesOf, parsersOf } from "./shippedParsers";
import type { Manifest } from "../../../src/world";
import { worldFile, worldJson } from "../worldFile";

const manifest = worldJson("manifest.json") as Manifest;
const { files } = manifest;
const gone = () => Promise.reject(new Error("HTTP 404"));
const give = (bytes: ArrayBuffer) => () => Promise.resolve(bytes);
const cut = (name: string) => worldFile(name).slice(0, -5);
const nonsense = new TextEncoder().encode("<!doctype html><title>404</title>").buffer;

describe("REQ-080 the files that the game needs", () => {
  it("reads the shipped files", async () => {
    const named = await readManifest(() => Promise.resolve(manifest));
    // The address of each file names its release.
    const all = [...Object.values(named.files), ...(named.groundTiles?.files ?? [])];
    // 13 files of the whole map, the sports ground, three school yards, the forest grid of the
    // animals, and the ground tiles.
    expect(all).toHaveLength(18 + 59);
    for (const name of all) expect(name).toMatch(/^[\w/-]+(\.[a-z]+)+\?v=[0-9a-f]{8}$/);
    expect({ ...named, files, groundTiles: manifest.groundTiles }).toEqual(manifest);
    const { terrain: grid } = manifest;
    const heights = await readTerrain(grid, give(worldFile(files.terrain)));
    expect(heights.byteLength).toBe(2 * grid.width * grid.height);
    const collision = worldFile(files.collision);
    expect(await readCollision(give(collision))).toBe(collision);
  });

  it.each([
    ["missing", gone],
    ["not an object", () => Promise.resolve(null)],
    ["without its files", () => Promise.resolve({ ...manifest, files: {} })],
    ["without a list", () => Promise.resolve({})],
    ["without the ground", () => Promise.resolve({ ...manifest, terrain: undefined })],
    ["without a start", () => Promise.resolve({ ...manifest, spawn: undefined })],
    ["without its tiles", () => Promise.resolve({ ...manifest, groundTiles: undefined })],
  ])("names the list of the files when it is %s", async (_, load) => {
    await expect(readManifest(load)).rejects.toMatchObject({ what: "The list of the world files" });
  });

  it.each([
    ["missing", gone, gone],
    ["cut short", give(cut(files.terrain)), give(cut(files.collision))],
    ["a page of the server", give(nonsense), give(nonsense)],
    ["empty", give(new ArrayBuffer(0)), give(new ArrayBuffer(0))],
  ])("names the ground and the walls when their file is %s", async (_, terrain, collision) => {
    await expect(readTerrain(manifest.terrain, terrain)).rejects.toBeInstanceOf(NeededFileError);
    await expect(readCollision(collision)).rejects.toMatchObject({
      what: "The walls of the houses",
    });
  });

  it("says so when the ground is a file of an older pipeline", async () => {
    const plain = new ArrayBuffer(2 * manifest.terrain.width * manifest.terrain.height);
    await expect(readTerrain(manifest.terrain, give(plain))).rejects.toThrow(
      "The terrain file is not of format TER2, which this game reads.",
    );
  });

  it("does not take a wall without a place", async () => {
    const bytes = worldFile(files.collision);
    new DataView(bytes).setFloat32(6, NaN, true);
    await expect(readCollision(give(bytes))).rejects.toMatchObject({
      message: "The walls of the houses did not load: a wall has no place",
    });
  });
});

describe("REQ-080 the trees", () => {
  const classes = worldFile(files.treeClasses as string);

  it("stand with their classes, and without them in the older format", async () => {
    const warn = vi.fn();
    const trees = await readTrees(give(worldFile(files.trees)), Promise.resolve(classes), warn);
    expect(parseTrees(trees)).toHaveLength(classes.byteLength);
    expect(await readTrees(give(trees), undefined, warn)).toBe(trees);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["the trees are missing", gone, give(classes)],
    ["the trees are cut short", give(cut(files.trees)), give(classes)],
    ["the classes are missing", give(worldFile(files.trees)), gone],
    ["the classes are cut short", give(worldFile(files.trees)), give(classes.slice(0, -1))],
  ])("are left out when %s", async (_, load, kinds) => {
    const warn = vi.fn();
    expect((await readTrees(load, kinds(), warn)).byteLength).toBe(0);
    expect(warn.mock.calls).toEqual([
      [expect.stringMatching(/^The trees did not load; the game starts without: /)],
    ]);
  });
});

describe("REQ-080 the files that the game can do without", () => {
  it.each(Object.entries(parsersOf(files)))(
    "%s: a cut or wrong file throws, so it is left out",
    (name, read) => {
      const bytes = worldFile(name);
      expect(() => read(bytes)).not.toThrow();
      expect(() => read(bytes.slice(0, Math.floor(bytes.byteLength / 2)))).toThrow();
      expect(() => read(nonsense)).toThrow();
      expect(() => read(new ArrayBuffer(0))).toThrow();
      for (const wrong of parsePlacesOf(name)) expect(() => read(wrong)).toThrow();
    },
  );
});
