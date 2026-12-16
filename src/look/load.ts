// SPDX-License-Identifier: GPL-3.0-or-later
// Browser glue: fetch and the texture loader need a page. The e2e tests load the real slice
// through it; buildLook (world.ts) and the format 2 helpers are unit-tested.
import { TextureLoader } from "three";
import type { Manifest } from "../world";
import { lookTextures } from "./credits";
import { isFormat2, tileRects } from "./format2";
import type { QualitySetting } from "./quality";
import type { LookAssets } from "./world";

/** Loads the format 2 extras (mask, tree classes, CC0 textures); undefined for format 1. */
export async function loadLookAssets(
  manifest: Manifest,
  manifestUrl: URL,
  fetchFile: (url: URL) => Promise<Response>,
  quality: QualitySetting,
): Promise<LookAssets | undefined> {
  if (!isFormat2(manifest)) return undefined;
  const { groundTiles, files } = manifest;
  const loader = new TextureLoader();
  const at = (path: string) => new URL(path, manifestUrl).href;
  const texture = (name: keyof typeof lookTextures) =>
    loader.loadAsync(
      new URL(import.meta.env.BASE_URL + lookTextures[name].path, document.baseURI).href,
    );
  async function loadGroundDetail() {
    const [mask, grass, forestFloor, asphalt] = await Promise.all([
      loader.loadAsync(at(files.landclass)),
      texture("grass"),
      texture("forestFloor"),
      texture("asphalt"),
    ]);
    return { mask, grass, forestFloor, asphalt };
  }
  const [treeClasses, plaster, roofTiles, groundDetail] = await Promise.all([
    fetchFile(new URL(files.treeClasses, manifestUrl)).then((response) => response.arrayBuffer()),
    texture("plaster"),
    texture("roofTiles"),
    quality === "high" ? loadGroundDetail() : undefined,
  ]);
  return {
    quality,
    rects: tileRects(groundTiles),
    treeClasses,
    plaster,
    roofTiles,
    groundDetail,
    loadTile: (rect) => loader.loadAsync(at(rect.file)),
  };
}
