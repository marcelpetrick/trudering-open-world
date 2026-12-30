// SPDX-License-Identifier: GPL-3.0-or-later
import { Texture } from "three";
import { parseTerrain } from "./game/terrainHeight";
import { needed, optional } from "./guard/files";
import { inTurns } from "./guard/steps";
import { createWorldFetch } from "./guard/worldFetch";
import { readCollision, readManifest, readTerrain, readTrees } from "./guard/worldFiles";
import type { Eye } from "./look/eyes";
import { readHouses } from "./look/houseFile";
import { loadLookAssets, loadPicture, loadTreeClasses } from "./look/load";
import type { QualitySetting } from "./look/quality";
import { TEXTURE_CREDITS } from "./roads/credits";
import { layGround } from "./roads/layGround";
import { loadRoads } from "./roads/load";
import { createGrounds, type Compile } from "./sport/ground";
import { loadStreetLife } from "./street";
import { hasFixedCameras } from "./street/speedTrap";
import { loadTreeTextures } from "./trees/textures";
import { worldSteps } from "./world";

const load = (url: URL, init?: RequestInit) => fetch(url, init);

/**
 * Fetches the Turnerschule slice next to the page and builds the world from it. The quality
 * (src/look/settings.ts) sets how far format 2 streams its 0.4 m ground tiles and whether
 * the detail textures are used. Without the ground, the houses or their walls it fails with a
 * NeededFileError; every other file has a simpler replacement and goes to `warn` (REQ-080).
 */
export async function loadWorld(
  quality: QualitySetting,
  warn: (text: string) => void,
  /** All files are here, and the world is built from them. */
  arrived: () => void,
  /** Builds the shaders of a part that comes later, before it shows (REQ-073). */
  compile?: Compile,
) {
  const manifestUrl = new URL(
    `${import.meta.env.BASE_URL}world/turnerschule/manifest.json`,
    document.baseURI,
  );
  const manifest = await readManifest(async () => {
    // Its address stays the same in each release, so the browser asks the server for a newer one.
    const fetchManifest = createWorldFetch(undefined, manifestUrl, load);
    return (await fetchManifest(manifestUrl, { cache: "no-cache" })).json();
  });
  const fetchFile = createWorldFetch(manifest.fileChecks, manifestUrl, load);
  type Name = "terrain" | "ground" | "buildings" | "trees" | "collision";
  const url = (name: Name) => new URL(manifest.files[name], manifestUrl);
  const buffer = async (name: Name) => (await fetchFile(url(name))).arrayBuffer();
  const terrainPromise = readTerrain(manifest.terrain, () => buffer("terrain"));
  const roadFile = manifest.files.roads;
  const roadPromise = roadFile
    ? terrainPromise.then((terrain) =>
        optional(
          "The roads",
          () =>
            loadRoads(
              new URL(roadFile, manifestUrl),
              fetchFile,
              parseTerrain(manifest.terrain, terrain),
              warn,
              quality,
            ),
          undefined,
          warn,
        ),
      )
    : undefined;
  const [terrain, ground, buildings, trees, collision, roads, treeTextures, look] =
    await Promise.all([
      terrainPromise,
      optional(
        "The photo of the ground",
        async () => loadPicture(await fetchFile(url("ground"))),
        new Texture(),
        warn,
      ),
      needed("houses", async () => readHouses(await buffer("buildings"))),
      readTrees(() => buffer("trees"), loadTreeClasses(manifest, manifestUrl, fetchFile), warn),
      readCollision(() => buffer("collision")),
      roadPromise,
      loadTreeTextures(warn, quality),
      loadLookAssets(manifest, manifestUrl, fetchFile, quality, warn),
    ]);
  arrived();
  const world = await inTurns(
    worldSteps(
      manifest,
      { terrain, ground, buildings, trees, collision, look },
      { treeTextures, ...(roads && { isVerge: (x, z) => roads.surfaceAt(x, z) === "other" }) },
    ),
  );
  // The manifest location and its file list, for files that buildWorld does not read (signs.json).
  const files: Readonly<Record<string, unknown>> = manifest.files;
  if (roads) world.group.add(roads.group);
  // REQ-069, REQ-018: the sports ground and the school yards load when the player comes near.
  const field = parseTerrain(manifest.terrain, terrain);
  const grounds = createGrounds(
    manifest,
    async (name) =>
      layGround(await (await fetchFile(new URL(name, manifestUrl))).arrayBuffer(), field),
    warn,
    compile,
  );
  world.group.add(...grounds.groups);
  const heightAt = roads?.groundAt ?? world.heightAt;
  const streetFile = manifest.files.streetlife;
  const streetLife = streetFile
    ? await optional(
        "The street life",
        () =>
          loadStreetLife(
            new URL(streetFile, manifestUrl),
            fetchFile,
            { terrain: heightAt },
            document.createElement("canvas"),
            hasFixedCameras(import.meta.env.MODE, location.search),
          ),
        undefined,
        warn,
      )
    : undefined;
  if (streetLife) world.group.add(streetLife.group);
  return {
    ...world,
    heightAt,
    attribution: roads ? [...world.attribution, ...TEXTURE_CREDITS] : world.attribution,
    roads,
    /** What the streets, the sports ground and the school yards show around a place. */
    streets: {
      update(x: number, z: number, others?: readonly Eye[]) {
        grounds.update(x, z, others);
        return roads?.update(x, z, others);
      },
      settled: () => grounds.settled(),
    },
    streetLife,
    /** The middle of the sports ground (REQ-069), for the crows (src/crows/pitches.ts). */
    sportsMiddle: manifest.sports,
    manifestUrl,
    files,
    /** Fetches one of the files and refuses one that belongs to another release (REQ-080). */
    fetchFile,
  };
}
