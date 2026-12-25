// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: the files of the world, each read and checked before the game builds on it. A file that is
 * cut short or not what it should be counts as missing, so no broken number gets into the game. The
 * game needs the list of files, the ground, the houses and their walls; it starts without the rest.
 */
import { parseCollision } from "../game/collision";
import { unpackTerrain } from "../game/terrainHeight";
import { parseTrees } from "../game/trees";
import { isFormat2, repackTrees } from "../look/format2";
import type { Manifest } from "../world";
import { needed, optional } from "./files";
import { withVersions } from "./worldFetch";

type Bytes = () => Promise<ArrayBuffer>;
type Warn = (text: string) => void;

const NEEDED_FILES = ["terrain", "ground", "buildings", "trees", "collision"] as const;

function checkManifest(value: unknown): Manifest {
  const manifest = value as Partial<Manifest> | null;
  for (const name of NEEDED_FILES) {
    if (typeof manifest?.files?.[name] !== "string") throw new Error(`no file for ${name}`);
  }
  const { terrain, spawn } = manifest as Partial<Manifest>;
  const numbers = [
    ...(["width", "height", "step", "xMin", "zMin", "heightUnit"] as const).map(
      (name) => terrain?.[name],
    ),
    ...[0, 1, 2, 3].flatMap((index) => [spawn?.player[index], spawn?.car[index]]),
  ];
  if (!numbers.every(Number.isFinite))
    throw new Error("a number of the ground or the start is wrong");
  // Throws when a part of world format 2 is missing.
  isFormat2(manifest as Manifest);
  return manifest as Manifest;
}

/** The list of the files; the name of each one ends with its short hash, for its address. */
export const readManifest = (load: () => Promise<unknown>): Promise<Manifest> =>
  needed("The list of the world files", async () => withVersions(checkManifest(await load())));

/** The heights of the ground, as parseTerrain reads them. */
export const readTerrain = (grid: Manifest["terrain"], load: Bytes): Promise<ArrayBuffer> =>
  needed("The shape of the ground", async () => unpackTerrain(grid, await load()));

export const readCollision = (load: Bytes): Promise<ArrayBuffer> =>
  needed("The walls of the houses", async () => {
    const bytes = await load();
    const rings = parseCollision(bytes);
    if (!rings.every((ring) => ring.every(({ x, z }) => Number.isFinite(x + z)))) {
      throw new Error("a wall has no place");
    }
    return bytes;
  });

/** The trees with their classes in the records of parseTrees; without a good file there are none. */
export const readTrees = (
  load: Bytes,
  classes: Promise<ArrayBuffer> | undefined,
  warn: Warn,
): Promise<ArrayBuffer> =>
  optional(
    "The trees",
    async () => {
      const [records, kinds] = await Promise.all([load(), classes]);
      const trees = kinds ? repackTrees(records, kinds) : records;
      parseTrees(trees);
      return trees;
    },
    new ArrayBuffer(0),
    warn,
  );
