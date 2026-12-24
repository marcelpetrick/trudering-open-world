// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from "vitest";
import { loadTileTexture } from "../../../src/look/tileImage";

const url = new URL("https://example.test/ground/1_2.webp");

function setup() {
  const bitmap = { width: 4, height: 4, close: vi.fn() };
  const decode = vi.fn<(image: Blob, options: ImageBitmapOptions) => Promise<ImageBitmap>>(() =>
    Promise.resolve(bitmap as unknown as ImageBitmap),
  );
  return { bitmap, decode };
}

describe("loadTileTexture (REQ-073)", () => {
  it("decodes the image as a bitmap that needs no more work on upload", async () => {
    const { bitmap, decode } = setup();
    const fetchFile = vi.fn<(file: URL) => Promise<Response>>(() =>
      Promise.resolve(new Response("webp")),
    );
    const texture = await loadTileTexture(url, fetchFile, decode);
    expect(fetchFile.mock.calls).toEqual([[url]]);
    expect(await decode.mock.calls[0]?.[0].text()).toBe("webp");
    // The bitmap is turned over here, because WebGL ignores flipY for bitmaps.
    expect(decode.mock.calls[0]?.[1]).toEqual({
      imageOrientation: "flipY",
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    });
    expect(texture.image).toBe(bitmap);
    expect(texture.flipY).toBe(false);
    expect(texture.version).toBe(1);
  });

  it("frees the bitmap together with the texture", async () => {
    const { bitmap, decode } = setup();
    const texture = await loadTileTexture(url, () => Promise.resolve(new Response("")), decode);
    expect(bitmap.close).not.toHaveBeenCalled();
    texture.dispose();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it("passes a failed download on, so that the tile is asked for again later", async () => {
    const { decode } = setup();
    const offline = () => Promise.reject(new Error("offline"));
    await expect(loadTileTexture(url, offline, decode)).rejects.toThrow("offline");
    expect(decode).not.toHaveBeenCalled();
  });
});
