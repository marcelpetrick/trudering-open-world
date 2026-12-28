// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: where grass grows: the land classes and the aerial photo.
import { afterEach, expect, test, vi } from "vitest";
import { STRIP_ROWS, type SoftGroundTools } from "../../../src/fx/softBits";
import { isLawn, readLawnBits } from "../../../src/meadow/lawnBits";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

type Colour = readonly [number, number, number];
const LAWN: Colour = [78, 92, 58];
const DRY: Colour = [150, 146, 104];
const SOIL: Colour = [128, 108, 84];
const PAVING: Colour = [190, 188, 181];
const TRACK: Colour = [170, 92, 80];

test("REQ-079 grass grows on green ground without a class, and on a park also where it is dry", () => {
  expect(isLawn(0, ...LAWN)).toBe(true);
  expect(isLawn(1, ...LAWN)).toBe(true);
  expect(isLawn(0, ...DRY)).toBe(true);
  expect(isLawn(1, ...SOIL)).toBe(true);
  expect(isLawn(0, ...SOIL)).toBe(false);
});

test("REQ-079 no grass grows on paving, a running track, in the forest, on paved land or on water", () => {
  for (const kind of [0, 1]) {
    expect(isLawn(kind, ...PAVING)).toBe(false);
    expect(isLawn(kind, ...TRACK)).toBe(false);
  }
  for (const kind of [2, 3, 4]) expect(isLawn(kind, ...LAWN)).toBe(false);
});

const CLASSES = new Blob(["classes"]);
const PHOTO = new Blob(["photo"]);
/** 9 m wide, so that a row does not end with a byte, and a bit longer than one strip. */
const [WIDTH, HEIGHT] = [9, STRIP_ROWS + 3];

/** Paved land west of x = 4, else no class; the photo is green but for one row of paving. */
function openPictures() {
  const closed: string[] = [];
  const open = vi.fn((file: Blob) => {
    const name = file === CLASSES ? "classes" : "photo";
    if (name === "photo") expect(closed).toEqual(["classes"]);
    return Promise.resolve({
      rows(top: number, count: number) {
        const pixels = new Uint8ClampedArray(WIDTH * count * 4);
        for (let y = 0; y < count; y++)
          for (let x = 0; x < WIDTH; x++) {
            const colour = top + y === STRIP_ROWS + 1 ? PAVING : LAWN;
            pixels.set(name === "classes" ? [x < 4 ? 3 : 0] : colour, 4 * (y * WIDTH + x));
          }
        return pixels;
      },
      close: () => void closed.push(name),
    });
  });
  return { open, closed };
}
const REQUEST = { classes: CLASSES, photo: PHOTO, width: WIDTH, height: HEIGHT };

test("REQ-079 the map has one bit for each square metre, over the edge of a strip too", async () => {
  const { open, closed } = openPictures();
  const bits = await readLawnBits(REQUEST, open);
  expect(bits).toHaveLength(Math.ceil((WIDTH * HEIGHT) / 8));
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const cell = y * WIDTH + x;
      const bit = ((bits[cell >> 3] as number) >> (cell & 7)) & 1;
      expect(bit, `${x}, ${y}`).toBe(x >= 4 && y !== STRIP_ROWS + 1 ? 1 : 0);
    }
  expect(closed).toEqual(["classes", "photo"]);
});

/** Loads the worker into this page and sends it the request. */
async function askWorker(open: SoftGroundTools["open"]) {
  const { browserTools } = await import("../../../src/fx/softBits");
  vi.spyOn(browserTools, "open").mockImplementation(open);
  const page = { onmessage: undefined as unknown, postMessage: vi.fn() };
  vi.stubGlobal("self", page);
  await import("../../../src/meadow/lawnWorker");
  await (page.onmessage as (event: unknown) => Promise<void>)({ data: REQUEST });
  return page.postMessage;
}

test("REQ-079 the worker answers with the map and gives its memory away", async () => {
  const answer = await askWorker(openPictures().open);
  const [bits, options] = answer.mock.calls[0] as [Uint8Array, { transfer: unknown[] }];
  expect(bits).toHaveLength(Math.ceil((WIDTH * HEIGHT) / 8));
  expect(options.transfer).toEqual([bits.buffer]);
});

test("REQ-080 the worker answers with nothing when a picture is broken", async () => {
  const answer = await askWorker(() => Promise.reject(new Error("broken")));
  expect(answer.mock.calls).toEqual([[undefined]]);
});
