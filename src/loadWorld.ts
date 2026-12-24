// SPDX-License-Identifier: GPL-3.0-or-later
import { TextureLoader } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { parseTerrain } from "./game/terrainHeight";
import { repackTrees } from "./look/format2";
import { loadLookAssets } from "./look/load";
import type { QualitySetting } from "./look/quality";
import { TEXTURE_CREDITS } from "./roads/credits";
import { loadRoads } from "./roads/load";
import { createSportsGround } from "./sport/ground";
import { loadStreetLife } from "./street";
import { loadTreeTextures } from "./trees/textures";
import { unpack } from "./unpack";
import { buildWorld, type Manifest } from "./world";

async function fetchFile(url: URL) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url.pathname} (HTTP ${response.status}).`);
  return response;
}

/**
 * Fetches the Turnerschule slice next to the page and builds the world from it. The quality
 * (src/look/settings.ts) sets how far format 2 streams its 0.4 m ground tiles and whether
 * the detail textures are used.
 */
export async function loadWorld(quality: QualitySetting = "low") {
  const manifestUrl = new URL(
    `${import.meta.env.BASE_URL}world/turnerschule/manifest.json`,
    document.baseURI,
  );
  const manifest = (await (await fetchFile(manifestUrl)).json()) as Manifest;
  type Name = "terrain" | "ground" | "buildings" | "trees" | "collision";
  const url = (name: Name) => new URL(manifest.files[name], manifestUrl);
  const buffer = async (name: Name) =>
    unpack(await fetchFile(url(name)), manifest.files[name]).arrayBuffer();
  const houses = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const terrainPromise = buffer("terrain");
  const roadFile = manifest.files.roads;
  const roadPromise = roadFile
    ? terrainPromise.then((terrain) =>
        loadRoads(new URL(roadFile, manifestUrl), parseTerrain(manifest.terrain, terrain)),
      )
    : undefined;
  const [terrain, ground, buildings, trees, collision, roads, treeTextures, look] =
    await Promise.all([
      terrainPromise,
      new TextureLoader().loadAsync(url("ground").href),
      buffer("buildings").then((bytes) => houses.parseAsync(bytes, "")),
      buffer("trees"),
      buffer("collision"),
      roadPromise,
      loadTreeTextures(),
      loadLookAssets(manifest, manifestUrl, fetchFile, quality),
    ]);
  const world = buildWorld(
    manifest,
    {
      terrain,
      ground,
      buildings: buildings.scene,
      trees: look ? repackTrees(trees, look.treeClasses) : trees,
      collision,
      look,
    },
    { treeTextures, ...(roads && { isVerge: (x, z) => roads.surfaceAt(x, z) === "other" }) },
  );
  // The manifest location and its file list, for files that buildWorld does not read (signs.json).
  const files: Readonly<Record<string, unknown>> = manifest.files;
  if (roads) world.group.add(roads.group);
  // REQ-069: the pitches load when the player comes near.
  const { sports } = manifest.files;
  const pitches =
    sports && manifest.sports
      ? createSportsGround(
          async () => (await fetchFile(new URL(sports, manifestUrl))).arrayBuffer(),
          parseTerrain(manifest.terrain, terrain),
          manifest.sports,
        )
      : undefined;
  if (pitches) world.group.add(pitches.group);
  const heightAt = roads?.groundAt ?? world.heightAt;
  const streetFile = manifest.files.streetlife;
  const streetLife = streetFile
    ? await loadStreetLife(
        new URL(streetFile, manifestUrl),
        { terrain: heightAt },
        document.createElement("canvas"),
      ).catch((error: unknown) => {
        console.warn("Could not load street life", error);
        return undefined;
      })
    : undefined;
  if (streetLife) world.group.add(streetLife.group);
  return {
    ...world,
    heightAt,
    attribution: roads ? [...world.attribution, ...TEXTURE_CREDITS] : world.attribution,
    roads: roads && {
      ...roads,
      update(x: number, z: number) {
        pitches?.update(x, z);
        return roads.update(x, z);
      },
    },
    streetLife,
    manifestUrl,
    files,
  };
}
