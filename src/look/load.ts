// SPDX-License-Identifier: GPL-3.0-or-later
// Browser glue: fetch and the texture loader need a page. The e2e tests load the real slice
// through it; buildLook (world.ts) and the format 2 helpers are unit-tested.
import { TextureLoader } from "three";
import type { Manifest } from "../world";
import { HOUSE_TEXTURES, lookTextures } from "./credits";
import { localStyles, type OsmRows } from "./houseRules";
import type { HouseStyles } from "./houseStyle";
import { isFormat2, tileRects } from "./format2";
import type { QualitySetting } from "./quality";
import { loadTileTexture } from "./tileImage";
import type { LookAssets } from "./world";

async function loadHouseStyles(response: Response): Promise<HouseStyles | undefined> {
  // Preview may serve the precompressed asset with Content-Encoding. Fetch decodes that body.
  const source = response.headers.has("content-encoding")
    ? response
    : new Response(response.body?.pipeThrough(new DecompressionStream("gzip")));
  const { facades, rows = {} } = (await source.json()) as { facades?: HouseStyles; rows?: OsmRows };
  return facades && localStyles(facades, rows);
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
  const image = (path: string) =>
    loader.loadAsync(new URL(import.meta.env.BASE_URL + path, document.baseURI).href);
  const texture = (name: keyof typeof lookTextures) => image(lookTextures[name].path);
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
  const [treeClasses, groundDetail, houseStyles] = await Promise.all([
    fetchFile(new URL(files.treeClasses, manifestUrl)).then((response) => response.arrayBuffer()),
    quality === "high" ? loadGroundDetail() : undefined,
    appearance ? fetchFile(new URL(appearance, manifestUrl)).then(loadHouseStyles) : undefined,
  ]);
  return {
    quality,
    rects: tileRects(groundTiles),
    treeClasses,
    loadSurface: (name) => image(`${HOUSE_TEXTURES}${name}.webp`),
    houseStyles,
    groundDetail,
    loadTile: (rect) =>
      loadTileTexture(new URL(rect.file, manifestUrl), fetchFile, (image, options) =>
        createImageBitmap(image, options),
      ),
  };
}
