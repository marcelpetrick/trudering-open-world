// SPDX-License-Identifier: GPL-3.0-or-later
import { TextureLoader } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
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
  const url = (name: keyof Manifest["files"]) => new URL(manifest.files[name], manifestUrl);
  const buffer = async (name: keyof Manifest["files"]) =>
    (await fetchFile(url(name))).arrayBuffer();
  const [terrain, ground, buildings, trees, collision] = await Promise.all([
    buffer("terrain"),
    new TextureLoader().loadAsync(url("ground").href),
    new GLTFLoader().loadAsync(url("buildings").href),
    buffer("trees"),
    buffer("collision"),
  ]);
  const world = buildWorld(manifest, {
    terrain,
    ground,
    buildings: buildings.scene,
    trees,
    collision,
  });
  // The manifest location and its file list, for files that buildWorld does not read (signs.json).
  const files: Readonly<Record<string, unknown>> = manifest.files;
  return { ...world, manifestUrl, files };
}
