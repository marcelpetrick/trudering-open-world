// SPDX-License-Identifier: GPL-3.0-or-later
import { TextureLoader } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { parseTerrain } from "./game/terrainHeight";
import { TEXTURE_CREDITS } from "./roads/credits";
import { loadRoads } from "./roads/load";
import { loadTreeTextures } from "./trees/textures";
import { buildWorld, type Manifest } from "./world";

async function fetchFile(url: URL) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url.pathname} (HTTP ${response.status}).`);
  return response;
}

/** Fetches the Turnerschule slice next to the page and builds the world from it. */
export async function loadWorld() {
  const manifestUrl = new URL(
    `${import.meta.env.BASE_URL}world/turnerschule/manifest.json`,
    document.baseURI,
  );
  const manifest = (await (await fetchFile(manifestUrl)).json()) as Manifest;
  const url = (name: Exclude<keyof Manifest["files"], "roads">) =>
    new URL(manifest.files[name], manifestUrl);
  const buffer = async (name: Exclude<keyof Manifest["files"], "roads">) =>
    (await fetchFile(url(name))).arrayBuffer();
  const terrainPromise = buffer("terrain");
  const roadFile = manifest.files.roads;
  const roadPromise = roadFile
    ? terrainPromise.then((terrain) =>
        loadRoads(new URL(roadFile, manifestUrl), parseTerrain(manifest.terrain, terrain)),
      )
    : undefined;
  const [terrain, ground, buildings, trees, collision, roads, treeTextures] = await Promise.all([
    terrainPromise,
    new TextureLoader().loadAsync(url("ground").href),
    new GLTFLoader().loadAsync(url("buildings").href),
    buffer("trees"),
    buffer("collision"),
    roadPromise,
    loadTreeTextures(),
  ]);
  const world = buildWorld(
    manifest,
    { terrain, ground, buildings: buildings.scene, trees, collision },
    { treeTextures, ...(roads && { isVerge: (x, z) => roads.surfaceAt(x, z) === "other" }) },
  );
  // The manifest location and its file list, for files that buildWorld does not read (signs.json).
  const files: Readonly<Record<string, unknown>> = manifest.files;
  if (roads) world.group.add(roads.group);
  return {
    ...world,
    heightAt: roads?.groundAt ?? world.heightAt,
    attribution: roads ? [...world.attribution, ...TEXTURE_CREDITS] : world.attribution,
    roads,
    manifestUrl,
    files,
  };
}
