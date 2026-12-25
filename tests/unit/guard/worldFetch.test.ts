// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: the address and the size of each world file come from the list in manifest.json.
import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { createWorldFetch, withVersions, type FileCheck } from "../../../src/guard/worldFetch";

const text = '{"name":"Größe ⚽"}';
const size = new TextEncoder().encode(text).byteLength;
const packed = gzipSync(text);
const manifestUrl = new URL("https://example.org/game/world/turnerschule/manifest.json?old=1");
const sha256 = "0123456789abcdef";
const checks: Record<string, FileCheck> = {
  "signs.json": { bytes: size, sha256 },
  "roads.bin.gz": { bytes: packed.byteLength, unpacked: size, sha256 },
  "ground/2_0.webp": { bytes: size, sha256: "fedcba9876543210" },
};
const answer = (body: BodyInit, init?: ResponseInit) =>
  vi.fn(() => Promise.resolve(new Response(body, init)));
const at = (name: string) => new URL(name, manifestUrl);

describe("withVersions", () => {
  const groundTiles = { size: 512, px: 1280, xMin: 0, zMin: 0 };

  it("adds the short hash to the name of each file in the list", () => {
    const manifest = {
      files: { signs: "signs.json", roads: "roads.bin.gz", other: "other.bin" },
      groundTiles: { ...groundTiles, files: ["ground/2_0.webp"] },
      fileChecks: checks,
    };
    expect(withVersions(manifest)).toEqual({
      files: {
        signs: "signs.json?v=01234567",
        roads: "roads.bin.gz?v=01234567",
        other: "other.bin",
      },
      groundTiles: { ...groundTiles, files: ["ground/2_0.webp?v=fedcba98"] },
      fileChecks: checks,
    });
    expect(manifest.files.signs).toBe("signs.json");
  });

  it("leaves a world without tiles or without a list as it is", () => {
    const files = { signs: "signs.json" };
    expect(withVersions({ files })).toEqual({ files });
    expect(withVersions({ files, fileChecks: checks })).toEqual({
      files: { signs: "signs.json?v=01234567" },
      fileChecks: checks,
    });
  });
});

describe("createWorldFetch", () => {
  it("gives the content of a file with the right size, whatever its address adds", async () => {
    const fetcher = answer(text, { headers: { "content-type": "application/json" } });
    const fetchFile = createWorldFetch(checks, manifestUrl, fetcher);
    const url = at("signs.json?v=01234567");
    const file = await fetchFile(url, { cache: "force-cache" });
    expect(fetcher).toHaveBeenCalledWith(url, { cache: "force-cache" });
    expect(await file.json()).toEqual({ name: "Größe ⚽" });
    expect(new TextDecoder().decode(await file.arrayBuffer())).toBe(text);
    const blob = await file.blob();
    expect([blob.type, blob.size]).toEqual(["application/json", size]);
  });

  it("gives a blob without a type when the server names none", async () => {
    const fetchFile = createWorldFetch(checks, manifestUrl, answer(new Uint8Array(size)));
    expect((await (await fetchFile(at("ground/2_0.webp"))).blob()).type).toBe("");
  });

  it("unpacks a packed file, also when the server has unpacked it already", async () => {
    for (const fetcher of [
      answer(packed),
      answer(text, { headers: { "content-encoding": "gzip" } }),
    ]) {
      const file = await createWorldFetch(checks, manifestUrl, fetcher)(at("roads.bin.gz?v=1"));
      expect(await file.json()).toEqual({ name: "Größe ⚽" });
    }
  });

  it.each([
    ["too short", "signs.json", text.slice(1), size - 1],
    ["too long", "ground/2_0.webp", `${text} `, size + 1],
    ["of another release", "roads.bin.gz", gzipSync(`${text}  `), size + 2],
  ])("refuses a file that is %s", async (_, name, body, found) => {
    const fetchFile = createWorldFetch(checks, manifestUrl, answer(body));
    await expect(fetchFile(at(name))).rejects.toThrow(
      `/game/world/turnerschule/${name} has ${found} bytes, but ${size} belong to this release.`,
    );
  });

  it("refuses a packed file that is cut short, and an answer that is no file", async () => {
    const cut = createWorldFetch(checks, manifestUrl, answer(packed.subarray(0, -9)));
    await expect(cut(at("roads.bin.gz"))).rejects.toThrow();
    const gone = createWorldFetch(checks, manifestUrl, answer("", { status: 404 }));
    await expect(gone(at("signs.json"))).rejects.toThrow(
      "Could not load /game/world/turnerschule/signs.json (HTTP 404).",
    );
  });

  it("does not compare a file that is not in the list", async () => {
    for (const list of [checks, undefined]) {
      const file = await createWorldFetch(list, manifestUrl, answer("[]"))(at("new.json"));
      expect(await file.json()).toEqual([]);
    }
  });
});
