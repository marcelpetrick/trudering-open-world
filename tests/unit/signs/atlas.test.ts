// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { packAtlas, plateFrame, plateText } from "../../../src/signs/atlas";

const oneLine = (width: number) => ({ width, height: 0.18 });

describe("street-sign atlas packing", () => {
  it("packs nothing into an empty 1024 px atlas", () => {
    expect(packAtlas([])).toEqual({ width: 1024, height: 0, slots: [] });
  });

  it("packs the tallest plate first, 512 px per metre, 8 px apart from every edge", () => {
    const atlas = packAtlas([oneLine(0.5), { width: 1, height: 0.3 }]);
    expect(atlas.width).toBe(1024);
    expect(atlas.height).toBe(170);
    expect(atlas.slots).toEqual([
      {
        x: 536,
        y: 8,
        w: 256,
        h: 92,
        uv: [536.5 / 1024, 1 - 99.5 / 170, 255 / 1024, 91 / 170],
      },
      {
        x: 8,
        y: 8,
        w: 512,
        h: 154,
        uv: [8.5 / 1024, 1 - 161.5 / 170, 511 / 1024, 153 / 170],
      },
    ]);
  });

  it("keeps equal heights in name order and starts a new row when one is full", () => {
    const atlas = packAtlas([oneLine(1), oneLine(1), oneLine(0.4)]);
    expect(atlas.slots.map(({ x, y }) => [x, y])).toEqual([
      [8, 8],
      [8, 116],
      [536, 116],
    ]);
    expect(atlas.height).toBe(216);
  });

  it("widens the atlas until it is no taller than wide, up to 4096 px", () => {
    expect(packAtlas(Array.from({ length: 40 }, () => oneLine(1)))).toMatchObject({
      width: 2048,
      height: 14 * 108,
    });
    expect(packAtlas(Array.from({ length: 400 }, () => oneLine(1)))).toMatchObject({
      width: 4096,
      height: 58 * 108,
    });
  });
});

describe("street-sign plate face", () => {
  const slot = { x: 8, y: 8, w: 512, h: 154, uv: [0, 0, 1, 1] as const };

  it("centres one or two text lines on the plate", () => {
    const pitch = 1.2 * 0.1 * 512;
    const twoLines = { lines: ["Friedrich-", "Weg"], width: 1, height: 0.3, fontSize: 0.1 };
    expect(plateText(slot, twoLines)).toEqual([
      { text: "Friedrich-", x: 264, y: 85 - pitch / 2, maxWidth: 512 - 30.72, fontPixels: 51.2 },
      { text: "Weg", x: 264, y: 85 + pitch / 2, maxWidth: 512 - 30.72, fontPixels: 51.2 },
    ]);
    expect(plateText(slot, { ...twoLines, lines: ["Weg"], fontSize: 0.07 })).toEqual([
      { text: "Weg", x: 264, y: 85, maxWidth: 512 - 30.72, fontPixels: 0.07 * 512 },
    ]);
  });

  it("draws the white border line 12 mm inside the plate edge, 7 mm wide", () => {
    const frame = plateFrame(slot);
    expect(frame.lineWidth).toBeCloseTo(3.584, 9);
    expect(frame.x).toBeCloseTo(8 + 6.144 + 1.792, 9);
    expect(frame.y).toBeCloseTo(8 + 6.144 + 1.792, 9);
    expect(frame.w).toBeCloseTo(512 - 2 * 6.144 - 3.584, 9);
    expect(frame.h).toBeCloseTo(154 - 2 * 6.144 - 3.584, 9);
    // The line follows the 25 mm plate corner, so its radius is the corner minus the inset.
    expect(frame.radius).toBeCloseTo((0.025 - 0.012 - 0.0035) * 512, 9);
  });
});
