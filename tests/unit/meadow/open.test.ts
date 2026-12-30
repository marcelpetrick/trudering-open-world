// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the meadow loads its map in a worker, and without the map there is none.
import { PerspectiveCamera, Texture } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openMeadow, readLawns, type MeadowWorld } from "../../../src/meadow/open";
import { worldFile } from "../worldFile";

const BOUNDS = { xMin: -40, zMin: -40, xMax: 40, zMax: 40 };
const LAWNS = new Uint8Array(800).fill(255);

/** What the worker does with a request. */
let answer: (worker: FakeWorker) => void;
const workers: FakeWorker[] = [];
class FakeWorker {
  onmessage?: (event: { data: unknown }) => void;
  onerror?: (event: { preventDefault: () => void }) => void;
  request: unknown;
  terminate = vi.fn();
  constructor() {
    workers.push(this);
  }
  postMessage(request: unknown) {
    this.request = request;
    answer(this);
  }
}
beforeEach(() => {
  workers.length = 0;
  answer = (worker) => worker.onmessage?.({ data: LAWNS });
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("OffscreenCanvas", vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function world(files: MeadowWorld["files"], photo: Texture | undefined = new Texture()) {
  const asked: string[] = [];
  const fetchFile = (url: URL) => {
    asked.push(url.href);
    const body = url.href.endsWith(".bin") ? worldFile("yard-turner.bin") : url.href;
    return Promise.resolve(new Response(body));
  };
  const of: MeadowWorld = {
    ...{ files, photo, fetchFile, area: { bounds: BOUNDS } },
    ...{ manifestUrl: new URL("https://game.example/world/manifest.json") },
    ...{ coverAt: () => undefined, inHouse: () => false, heightAt: () => 0 },
    ...{ ramps: [], houses: [], goals: [], warn: vi.fn() },
  };
  return { of, asked };
}
/** The middle of the yard in yard-turner.bin. */
const YARD = { x: 70, z: 70 };
const FILES = { landclass: "landclass.png", ground: "ground.webp" };
const WHO = {
  ...{ figure: undefined, blanket: undefined, car: { x: 0, z: 0, heading: 0 } },
  spec: { length: 4, width: 2 },
};

it("REQ-079 the meadow shows its grass once the map is there", async () => {
  const { of, asked } = world({ ...FILES, yardTurner: "yard-turner.bin" });
  const meadow = await openMeadow(of);
  if (!meadow) throw new Error("There is no meadow");
  expect(asked.map((url) => url.split("/").at(-1))).toEqual([
    ...["landclass.png", "ground.webp", "yard-turner.bin"],
  ]);
  expect(workers).toHaveLength(1);
  expect(workers[0]?.request).toMatchObject({ width: 80, height: 80 });
  expect(workers[0]?.terminate).toHaveBeenCalledOnce();
  const camera = new PerspectiveCamera(60, 16 / 9);
  camera.position.y = 2;
  camera.rotation.x = -0.3;
  meadow.show(camera, WHO, Infinity);
  expect(meadow.mesh.visible).toBe(true);
  // REQ-104: with two views there is no grass, and with one it is there again.
  meadow.show(undefined, WHO);
  expect(meadow.mesh.visible).toBe(false);
  meadow.show(camera, WHO);
  expect(meadow.mesh.visible).toBe(true);
  meadow.dispose();
});

it.each([
  ["is missing", () => Promise.reject(new Error("404"))],
  ["is broken", () => Promise.resolve(new Response("no roads"))],
])("REQ-080 a file with courts that %s leaves out only its own courts", async (_, load) => {
  /** The groups of tufts in view over the yard of the school. */
  const shown = async (files: MeadowWorld["files"], warn = vi.fn()) => {
    const { of } = world(files);
    const fetchFile = (url: URL) => (url.href.endsWith("sports.bin") ? load() : of.fetchFile(url));
    const bounds = { xMin: YARD.x - 40, zMin: YARD.z - 40, xMax: YARD.x + 40, zMax: YARD.z + 40 };
    const meadow = await openMeadow({ ...of, fetchFile, warn, area: { bounds } });
    if (!meadow) throw new Error("There is no meadow");
    const camera = new PerspectiveCamera(60, 16 / 9);
    camera.position.set(YARD.x, 2, YARD.z);
    camera.rotation.x = -0.3;
    meadow.show(camera, WHO, Infinity);
    const { geometry } = meadow.mesh;
    meadow.dispose();
    return { groups: geometry.instanceCount, warnings: warn.mock.calls.flat() };
  };
  const yard = { ...FILES, yardTurner: "yard-turner.bin" };
  const [all, free] = [await shown(yard), await shown(FILES)];
  expect(all.groups).toBeLessThan(free.groups);
  const broken = await shown({ ...yard, sports: "sports.bin" });
  expect(broken.groups).toBe(all.groups);
  expect(broken.warnings).toEqual([expect.stringContaining("The courts of sports.bin")]);
  expect(all.warnings).toEqual([]);
});

it.each([
  ["no map of the land classes", { ground: "ground.webp" }],
  ["no photo", { landclass: "landclass.png" }],
])("REQ-079 a world with %s has no meadow", async (_, files) => {
  const { of, asked } = world(files);
  expect(await openMeadow(of)).toBeUndefined();
  expect(asked).toEqual([]);
});

it("REQ-079 a world whose photo did not load has no meadow", async () => {
  const { of } = world(FILES);
  expect(await openMeadow({ ...of, photo: undefined })).toBeUndefined();
});

it("REQ-079 there is no meadow when the worker fails or cannot run", async () => {
  const preventDefault = vi.fn();
  answer = (worker) => worker.onerror?.({ preventDefault });
  expect(await openMeadow(world(FILES).of)).toBeUndefined();
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(workers[0]?.terminate).toHaveBeenCalledOnce();
  vi.stubGlobal("OffscreenCanvas", undefined);
  const request = { classes: new Blob(), photo: new Blob(), width: 1, height: 1 };
  expect(await readLawns(request)).toBeUndefined();
  expect(workers).toHaveLength(1);
});
