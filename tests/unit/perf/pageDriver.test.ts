// SPDX-License-Identifier: GPL-3.0-or-later
// The meter of the scene benchmark counts what really goes to the graphics card.
import { afterEach, expect, it, vi } from "vitest";
import { installMeter } from "../../perf/pageDriver.ts";

const UPLOADS = [
  ...["bufferData", "bufferSubData"],
  ...["texImage2D", "texSubImage2D", "texImage3D", "texSubImage3D"],
] as const;
type Upload = (typeof UPLOADS)[number];

const FORMATS = {
  ...{ RED: 0x1903, RG: 0x8227, RGB: 0x1907, RGBA: 0x1908 },
  ...{ RED_INTEGER: 0x8d94, RG_INTEGER: 0x8228, RGBA_INTEGER: 0x8d99 },
};
const { RED, RG, RGB, RGBA, RED_INTEGER, RG_INTEGER, RGBA_INTEGER } = FORMATS;

/** Installs the meter in a page with a graphics card that does nothing. Gives the bytes of a call. */
function page() {
  const nothing = () => undefined;
  const calls = [
    ...["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"],
    ...["drawRangeElements", "getExtension", "getSyncParameter"],
  ];
  const card = Object.fromEntries([...UPLOADS, ...calls].map((name) => [name, nothing])) as Record<
    Upload,
    (...args: unknown[]) => void
  >;
  const window = {} as { benchMeter: { uploads: number; uploadBytes: number } };
  vi.stubGlobal("window", window);
  vi.stubGlobal("WebGL2RenderingContext", { ...FORMATS, prototype: card });
  vi.stubGlobal(
    "PerformanceObserver",
    class {
      observe = nothing;
    },
  );
  installMeter();
  return (name: Upload, ...args: unknown[]) => {
    const { uploadBytes, uploads } = window.benchMeter;
    card[name](...args);
    expect(window.benchMeter.uploads).toBe(uploads + 1);
    return window.benchMeter.uploadBytes - uploadBytes;
  };
}
afterEach(() => vi.unstubAllGlobals());

const [TARGET, LEVEL, INSIDE, TYPE] = [0x0de1, 0, 0x8814, 0x1406];

it("counts the values of a buffer that are sent, not the whole buffer", () => {
  const sent = page();
  const values = new Float32Array(1000);
  expect(sent("bufferData", TARGET, values, 0)).toBe(4000);
  // Room without values has its size in bytes.
  expect(sent("bufferData", TARGET, 640, 0)).toBe(640);
  expect(sent("bufferSubData", TARGET, 0, values, 16, 32)).toBe(128);
  // A length of 0 means up to the end.
  expect(sent("bufferSubData", TARGET, 0, values, 0, 0)).toBe(4000);
});

it("counts the texels of the part of a texture, whatever the size of its source", () => {
  const sent = page();
  const floats = new Float32Array(4 * 512 * 512);
  const part = (format: number, source: object) =>
    sent("texSubImage2D", TARGET, LEVEL, 3, 7, 88, 1, format, TYPE, source);
  // One row of the grass: 88 texels of four floats.
  expect(part(RGBA, floats)).toBe(88 * 16);
  expect(part(RG, floats)).toBe(88 * 8);
  expect(part(RED, new Uint8Array(9999))).toBe(88);
  expect(part(RED_INTEGER, new Uint32Array(9999))).toBe(88 * 4);
  expect(part(RG_INTEGER, new Uint16Array(9999))).toBe(88 * 4);
  expect(part(RGBA_INTEGER, new Uint8Array(9999))).toBe(88 * 4);
  // With an offset into the source after it.
  expect(sent("texSubImage2D", TARGET, LEVEL, 0, 0, 2, 3, RGBA, TYPE, floats, 64)).toBe(6 * 16);
  expect(sent("texSubImage3D", TARGET, LEVEL, 0, 0, 5, 8, 4, 2, RGBA, TYPE, floats)).toBe(64 * 16);
  expect(sent("texImage2D", TARGET, LEVEL, INSIDE, 512, 512, 0, RGBA, TYPE, floats)).toBe(
    floats.byteLength,
  );
  const deep = new Uint8Array(4 * 4 * 4 * 3);
  expect(sent("texImage3D", TARGET, LEVEL, INSIDE, 4, 4, 4, 0, RGB, TYPE, deep)).toBe(192);
});

it("counts one value for a texel whose channels share it", () => {
  const sent = page();
  const packed = new Uint32Array(100);
  const part = (type: number) =>
    sent("texSubImage2D", TARGET, LEVEL, 0, 0, 5, 2, RGB, type, packed);
  // UNSIGNED_INT_5_9_9_9_REV and UNSIGNED_INT_10F_11F_11F_REV
  expect([0x8c3e, 0x8c3b].map(part)).toEqual([40, 40]);
});

it("counts a picture by its own size or by the part, and room without a source as nothing", () => {
  const sent = page();
  const picture = { width: 256, height: 128 };
  expect(sent("texImage2D", TARGET, LEVEL, INSIDE, RGBA, TYPE, picture)).toBe(256 * 128 * 4);
  expect(sent("texSubImage2D", TARGET, LEVEL, 0, 0, RGBA, TYPE, picture)).toBe(256 * 128 * 4);
  expect(sent("texSubImage2D", TARGET, LEVEL, 0, 0, 10, 4, RGBA, TYPE, picture)).toBe(160);
  expect(sent("texImage2D", TARGET, LEVEL, INSIDE, 512, 512, 0, RGBA, TYPE, null)).toBe(0);
  // From a buffer of the graphics card: what went there is counted there.
  expect(sent("texSubImage2D", TARGET, LEVEL, 0, 0, 10, 4, RGBA, TYPE, 128)).toBe(0);
});
