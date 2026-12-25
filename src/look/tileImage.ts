// SPDX-License-Identifier: GPL-3.0-or-later
import { Texture } from "three";
import type { FetchFile } from "../guard/worldFetch";

/**
 * Loads a ground tile as a decoded bitmap (REQ-073). The browser decodes an <img> only when it is
 * uploaded, which stops the frame for 40 to 65 ms per tile; a bitmap is decoded beside the frames.
 */
export async function loadTileTexture(
  url: URL,
  fetchFile: FetchFile,
  decode: (image: Blob, options: ImageBitmapOptions) => Promise<ImageBitmap>,
): Promise<Texture> {
  const bitmap = await decode(await (await fetchFile(url)).blob(), {
    // WebGL does not flip or convert a bitmap on upload, so it is done here.
    imageOrientation: "flipY",
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.needsUpdate = true;
  texture.addEventListener("dispose", () => bitmap.close());
  return texture;
}
