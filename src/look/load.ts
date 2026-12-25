// SPDX-License-Identifier: GPL-3.0-or-later
// Browser glue: fetch and the texture loader need a page. The e2e tests load the real slice
// through it; buildLook (world.ts) and the format 2 helpers are unit-tested.
import { TextureLoader } from "three";
import { optional } from "../guard/files";
import { messageOf } from "../guard/parts";
import { unpack } from "../unpack";
import type { Manifest } from "../world";
import { HOUSE_TEXTURES, lookTextures } from "./credits";
import { localStyles, type OsmRows } from "./houseRules";
import type { HouseStyles } from "./houseStyle";
import { isFormat2, tileRects } from "./format2";
import type { QualitySetting } from "./quality";
import { loadTileTexture } from "./tileImage";
import type { LookAssets } from "./world";

async function loadHouseStyles(response: Response): Promise<HouseStyles | undefined> {
  const { facades, rows = {} } = (await response.json()) as {
    facades?: HouseStyles;
    rows?: OsmRows;
  };
  return facades && localStyles(facades, rows);
}

/** The classes of the trees in format 2; undefined for format 1. */
export function loadTreeClasses(
  manifest: Manifest,
  manifestUrl: URL,
  fetchFile: (url: URL) => Promise<Response>,
): Promise<ArrayBuffer> | undefined {
  if (!isFormat2(manifest)) return undefined;
  const url = new URL(manifest.files.treeClasses, manifestUrl);
  return fetchFile(url).then((response) => response.arrayBuffer());
}

/**
 * Loads the format 2 extras (mask, house styles, CC0 textures); undefined for format 1. Without a
 * file of them the ground and the houses look simpler (REQ-080).
 */
export async function loadLookAssets(
  manifest: Manifest & { files: { buildingAppearance?: string } },
  manifestUrl: URL,
  fetchFile: (url: URL) => Promise<Response>,
  quality: QualitySetting,
  warn: (text: string) => void,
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
  const [groundDetail, houseStyles] = await Promise.all([
    quality === "high"
      ? optional("The detail of the ground", loadGroundDetail, undefined, warn)
      : undefined,
    appearance
      ? optional(
          "The colours of the houses",
          async () =>
            loadHouseStyles(unpack(await fetchFile(new URL(appearance, manifestUrl)), appearance)),
          undefined,
          warn,
        )
      : undefined,
  ]);
  return {
    quality,
    rects: tileRects(groundTiles),
    loadSurface: (name) =>
      image(`${HOUSE_TEXTURES}${name}.webp`).catch((error: unknown) => {
        warn(`The house picture ${name} did not load: ${messageOf(error)}`);
        throw error;
      }),
    houseStyles,
    groundDetail,
    loadTile: (rect) =>
      loadTileTexture(new URL(rect.file, manifestUrl), fetchFile, (image, options) =>
        createImageBitmap(image, options),
      ),
  };
}
