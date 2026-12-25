// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-081: where the ground is soft enough for tracks: the land classes and the aerial photo.
import { afterEach, expect, test, vi } from "vitest";
import {
  browserTools,
  isPlantOrSoil,
  STRIP_ROWS,
  type SoftGroundTools,
} from "../../../src/fx/softBits";
import { loadSoftGround, WORKER_TIME_LIMIT } from "../../../src/fx/softGround";

afterEach(() => void vi.unstubAllGlobals());

type Colour = readonly [number, number, number];
const LAWN: Colour = [78, 92, 58];
const DRY: Colour = [150, 146, 104];
const SOIL: Colour = [128, 108, 84];
const PAVING: Colour = [190, 188, 181];
const RUNNING_TRACK: Colour = [170, 92, 80];

/** Grass in the deep shade of a tree, and a yard of grey gravel (A-76). */
const SHADED: Colour = [35, 42, 36];
const GRAVEL: Colour = [128, 126, 120];

test("lawn, also in deep shade, dry grass and soil count as soft; paving, gravel, asphalt and red rubber do not", () => {
  for (const [r, g, b] of [LAWN, SHADED, DRY, SOIL]) expect(isPlantOrSoil(r, g, b)).toBe(true);
  for (const [r, g, b] of [PAVING, GRAVEL, RUNNING_TRACK, [96, 97, 95], [30, 33, 31]] as const)
    expect(isPlantOrSoil(r, g, b)).toBe(false);
});

/** A picture of one colour or value for each metre, from its top left corner. */
function setup(
  size: number,
  classAt: (x: number, y: number) => number,
  photoAt = (): Colour => LAWN,
) {
  const closed: string[] = [];
  const pauses = vi.fn(() => Promise.resolve());
  const picture = (name: string, at: (x: number, y: number) => Colour) => ({
    rows(top: number, count: number) {
      expect(count).toBeLessThanOrEqual(STRIP_ROWS);
      const pixels = new Uint8ClampedArray(size * count * 4);
      for (let y = 0; y < count; y++)
        for (let x = 0; x < size; x++) pixels.set([...at(x, top + y), 255], 4 * (y * size + x));
      return pixels;
    },
    close: () => void closed.push(name),
  });
  const tools: SoftGroundTools = {
    open: (url) => {
      // One picture at a time is open: each takes some 60 MB.
      expect(closed).toHaveLength(url === "classes" ? 0 : 1);
      return Promise.resolve(
        url === "classes" ? picture(url, (x, y) => [classAt(x, y), 0, 0]) : picture(url, photoAt),
      );
    },
    pause: pauses,
  };
  const bounds = { xMin: -10, zMin: 20, xMax: size - 10, zMax: 20 + size };
  return { closed, pauses, load: () => loadSoftGround("classes", "photo", bounds, tools) };
}

test("grass and forest are soft, paved land and water are not, whatever the photo shows", async () => {
  // Four columns of 10 m: classes 1 to 4.
  const { load, closed, pauses } = setup(40, (x) => 1 + Math.floor(x / 10));
  const soft = await load();
  expect([-5, 5, 15, 25].map((x) => soft(x, 40))).toEqual([1, 1, 0, 0]);
  expect(closed).toEqual(["classes", "photo"]);
  // A pause after each strip of both pictures, so that no frame waits for all of them.
  expect(pauses).toHaveBeenCalledTimes(2 * Math.ceil(40 / STRIP_ROWS));
});

test("land without a class is soft where the photo shows plants or soil", async () => {
  const photo = (x: number, y: number): Colour => (y < 10 ? PAVING : x < 20 ? LAWN : SOIL);
  const { load } = setup(40, () => 0, photo as () => Colour);
  const soft = await load();
  expect(soft(0, 25)).toBe(0);
  expect(soft(0, 45)).toBe(1);
  expect(soft(20, 45)).toBe(1);
});

test("a red court in the class of the pitches is not soft, and a brown pitch is", async () => {
  const photo = (x: number): Colour => (x < 20 ? RUNNING_TRACK : [70, 72, 70]);
  const { load } = setup(40, () => 1, photo as () => Colour);
  const soft = await load();
  expect(soft(0, 40)).toBe(0);
  expect(soft(20, 40)).toBe(1);
});

test("the edge of a lawn is soft by degrees, a lone cell is noise, and outside is nothing", async () => {
  const { load } = setup(40, (x, y) => (x === 30 && y === 30 ? 1 : x < 10 ? 1 : 3));
  const soft = await load();
  // The lawn ends at x = 0; the share grows over the 3 m around it.
  const shares = [-2.5, -0.5, 0.5, 2.5].map((x) => soft(x, 40));
  expect(shares).toEqual([1, 0.75, 0, 0]);
  expect(soft(20.5, 50.5)).toBe(0);
  for (const [x, z] of [
    [-11, 40],
    [31, 40],
    [0, 19],
    [0, 61],
  ] as const)
    expect(soft(x, z)).toBe(0);
});

test("the browser decodes each picture beside the frames and copies it in strips", async () => {
  const bitmap = { width: 80, height: 20, close: vi.fn() };
  const decode = vi.fn(() => Promise.resolve(bitmap));
  const context = {
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray([1, 2, 3, 4]) })),
  };
  const getContext = vi.fn((): typeof context | null => context);
  const answer = { ok: true, status: 404, blob: () => Promise.resolve("file") };
  vi.stubGlobal("fetch", () => Promise.resolve(answer));
  vi.stubGlobal("createImageBitmap", decode);
  vi.stubGlobal("document", { createElement: () => ({ getContext }) });
  const picture = await browserTools.open("photo.webp", 40, 40);
  expect(decode).toHaveBeenCalledWith("file", {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  expect([...Array.from(picture.rows(10, 6))]).toEqual([1, 2, 3, 4]);
  // Two pixels of the photo for a metre across, and half a pixel for a metre down.
  expect(context.drawImage).toHaveBeenCalledWith(bitmap, 0, 5, 80, 3, 0, 0, 40, 6);
  expect(context.getImageData).toHaveBeenCalledWith(0, 0, 40, 6);
  picture.close();
  expect(bitmap.close).toHaveBeenCalledOnce();
  await expect(browserTools.pause()).resolves.toBeUndefined();

  // Without a page, in the worker, the strips go over a canvas of its own.
  vi.stubGlobal("document", undefined);
  const made = vi.fn();
  class Offscreen {
    getContext = getContext;
    constructor(...size: number[]) {
      made(...size);
    }
  }
  vi.stubGlobal("OffscreenCanvas", Offscreen);
  await browserTools.open("photo.webp", 40, 40);
  expect(made).toHaveBeenCalledWith(40, STRIP_ROWS);

  getContext.mockReturnValue(null);
  await expect(browserTools.open("photo.webp", 40, 40)).rejects.toThrow("no 2D canvas");
  answer.ok = false;
  await expect(browserTools.open("photo.webp", 40, 40)).rejects.toThrow("photo.webp (HTTP 404)");
});

interface WorkerStandIn {
  onmessage?: (event: { data: Uint8Array | undefined }) => void;
  onerror?: (event: { preventDefault: () => void }) => void;
  terminate: ReturnType<typeof vi.fn>;
  sent: unknown;
  readonly url: URL;
}

/** Puts a stand-in in the place of the worker of the browser; the list has each one that starts. */
function stubWorker(answer: (worker: WorkerStandIn) => void) {
  const made: WorkerStandIn[] = [];
  class FakeWorker implements WorkerStandIn {
    onmessage?: (event: { data: Uint8Array | undefined }) => void;
    onerror?: (event: { preventDefault: () => void }) => void;
    terminate = vi.fn();
    sent: unknown;
    constructor(readonly url: URL) {
      made.push(this);
    }
    postMessage(request: unknown) {
      this.sent = request;
      answer(this);
    }
  }
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("OffscreenCanvas", vi.fn());
  return made;
}

test("a worker reads the pictures where the browser can: the page opens none", async () => {
  // 40 x 40 m, all soft.
  const made = stubWorker((worker) => worker.onmessage?.({ data: new Uint8Array(200).fill(255) }));
  const { load, closed, pauses } = setup(40, () => 3);
  const soft = await load();
  expect(soft(5, 40)).toBe(1);
  expect([closed, pauses.mock.calls]).toEqual([[], []]);
  expect(made).toHaveLength(1);
  const worker = made[0] as WorkerStandIn;
  expect(worker.url.pathname).toMatch(/softGroundWorker/);
  expect(worker.sent).toEqual({ classesUrl: "classes", photoUrl: "photo", width: 40, height: 40 });
  // Its memory goes with it.
  expect(worker.terminate).toHaveBeenCalledOnce();
});

test("the page reads the pictures itself when the worker fails or cannot start", async () => {
  const preventDefault = vi.fn();
  for (const answer of [
    (worker: WorkerStandIn) => worker.onmessage?.({ data: undefined }),
    (worker: WorkerStandIn) => worker.onerror?.({ preventDefault }),
    () => {
      throw new Error("no worker here");
    },
  ]) {
    stubWorker(answer);
    const { load, closed } = setup(40, () => 1);
    const soft = await load();
    expect(soft(5, 40)).toBe(1);
    expect(closed).toEqual(["classes", "photo"]);
  }
  // Else the browser reports an error that nobody caught.
  expect(preventDefault).toHaveBeenCalledOnce();
});

test("the page takes over from a worker that never answers", async () => {
  vi.useFakeTimers();
  try {
    const made = stubWorker(() => undefined);
    const { load, closed } = setup(40, () => 1);
    const loading = load();
    await vi.advanceTimersByTimeAsync(WORKER_TIME_LIMIT);
    expect((await loading)(5, 40)).toBe(1);
    expect(closed).toEqual(["classes", "photo"]);
    expect(made[0]?.terminate).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
