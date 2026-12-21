// SPDX-License-Identifier: GPL-3.0-or-later
// Browser glue: fetch and the texture loader need a page. The e2e tests load the real slice
// through it; buildLook (world.ts) and the format 2 helpers are unit-tested.
import { TextureLoader } from "three";
import type { Manifest } from "../world";
import { houseSurfaceTextures, lookTextures } from "./credits";
import type { HouseStyles } from "./houseStyle";
import { isFormat2, tileRects } from "./format2";
import type { QualitySetting } from "./quality";
import type { LookAssets } from "./world";

async function loadHouseStyles(response: Response): Promise<HouseStyles | undefined> {
  // Preview may serve the precompressed asset with Content-Encoding. Fetch decodes that body.
  const source = response.headers.has("content-encoding")
    ? response
    : new Response(response.body?.pipeThrough(new DecompressionStream("gzip")));
  return ((await source.json()) as { facades?: HouseStyles }).facades;
}

/** Loads the format 2 extras (mask, tree classes, CC0 textures); undefined for format 1. */
export async function loadLookAssets(
  manifest: Manifest & { files: { buildingAppearance?: string } },
  manifestUrl: URL,
  fetchFile: (url: URL) => Promise<Response>,
  quality: QualitySetting,
): Promise<LookAssets | undefined> {
  if (!isFormat2(manifest)) return undefined;
  const { groundTiles, files } = manifest;
  const loader = new TextureLoader();
  const at = (path: string) => new URL(path, manifestUrl).href;
  const textures = { ...lookTextures, ...houseSurfaceTextures };
  const texture = (name: keyof typeof textures) =>
    loader.loadAsync(
      new URL(import.meta.env.BASE_URL + textures[name].path, document.baseURI).href,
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
  const appearance = files.buildingAppearance;
  const [treeClasses, plaster, roofTiles, concrete, paving, groundDetail, houseStyles] =
    await Promise.all([
      fetchFile(new URL(files.treeClasses, manifestUrl)).then((response) => response.arrayBuffer()),
      texture("plaster"),
      texture("roofTiles"),
      appearance ? texture("concrete") : undefined,
      appearance ? texture("paving") : undefined,
      quality === "high" ? loadGroundDetail() : undefined,
      appearance ? fetchFile(new URL(appearance, manifestUrl)).then(loadHouseStyles) : undefined,
    ]);
  return {
    quality,
    rects: tileRects(groundTiles),
    treeClasses,
    plaster,
    roofTiles,
    concrete,
    paving,
    houseStyles,
    groundDetail,
    loadTile: (rect) => loader.loadAsync(at(rect.file)),
  };
}
