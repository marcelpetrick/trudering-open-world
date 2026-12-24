// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: the module that the game loads at the first door.
import { gzipSync } from "node:zlib";
import { BufferGeometry, Mesh } from "three";
import { describe, expect, it, vi } from "vitest";
import { createCharacter } from "../../../src/character";
import { readDoors, type HouseDoor } from "../../../src/inside/doors";
import { openHouses, type OpenOptions } from "../../../src/inside/open";
import { houseMesh, speechCanvas } from "./fixtures";

// Many houses are made here; a loaded machine needs more than the usual 5 s.
vi.setConfig({ testTimeout: 60_000 });

const mesh = houseMesh({ door: [0, 4, 1, 2.1] });
const [door] = readDoors(mesh) as [HouseDoor];
const url = new URL("https://example.org/tags.json.gz");
const packed = (value: unknown, headers = {}) =>
  new Response(gzipSync(JSON.stringify(value)), { headers });

async function kindWith(answer: () => Promise<Response>, over: Partial<OpenOptions> = {}) {
  const open = await openHouses({
    meshes: [new Mesh(new BufferGeometry()), mesh],
    places: Promise.resolve([]),
    appearance: url,
    fetchFile: answer,
    inHouse: () => false,
    player: createCharacter(),
    onStep: () => undefined,
    createCanvas: speechCanvas,
    ...over,
  });
  const house = open(door);
  house.dispose();
  return house.facts.kind;
}

describe("the houses behind the doors (REQ-065)", () => {
  it("take the tag of the building from the file that the game has loaded before", async () => {
    const fetchFile = vi.fn(() => Promise.resolve(packed({ rows: { 7: ["church"] } })));
    expect(await kindWith(fetchFile)).toBe("church");
    expect(fetchFile).toHaveBeenCalledExactlyOnceWith(url, { cache: "force-cache" });
  });

  it("read a file that the browser has unpacked already", async () => {
    const body = JSON.stringify({ rows: { 7: ["school"] } });
    const answer = new Response(body, { headers: { "content-encoding": "gzip" } });
    expect(await kindWith(() => Promise.resolve(answer))).toBe("school");
  });

  it("go by the size without a tag, without a file and with a broken one", async () => {
    expect(await kindWith(() => Promise.resolve(packed({ rows: { 7: [3] } })))).toBe("home");
    expect(await kindWith(() => Promise.resolve(packed({ rows: {} })))).toBe("home");
    expect(await kindWith(() => Promise.resolve(packed({})))).toBe("home");
    expect(await kindWith(() => Promise.resolve(new Response("no")))).toBe("home");
    expect(await kindWith(() => Promise.reject(new Error("offline")))).toBe("home");
    const never = vi.fn();
    expect(await kindWith(never, { appearance: undefined })).toBe("home");
    expect(never).not.toHaveBeenCalled();
  }, 60_000);

  it("say so when the walls are missing", async () => {
    await expect(kindWith(() => Promise.resolve(packed({})), { meshes: [] })).rejects.toThrow(
      "walls of the houses are missing",
    );
  });
});
