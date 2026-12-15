// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from "vitest";
import {
  atlasGrid,
  atlasSlot,
  createSignInstances,
  stackPlates,
  plateText,
} from "../../../src/signs/instances";
import type { AtlasLabel } from "../../../src/signs/instances";

const twoLines = { lines: ["Friedrich-", "Weg"], width: 0.98, height: 0.3, fontSize: 0.1 };

describe("street-sign atlas", () => {
  it("sizes a near-square grid of 260 x 81 px cells", () => {
    expect(atlasGrid(0)).toEqual({ columns: 1, width: 260, height: 0 });
    expect(atlasGrid(1)).toEqual({ columns: 1, width: 260, height: 81 });
    expect(atlasGrid(10)).toEqual({ columns: 2, width: 520, height: 405 });
  });

  it("places a plate in its cell and maps texture coordinates inside its border", () => {
    const grid = { columns: 2, width: 520, height: 405 };
    expect(atlasSlot(3, grid, twoLines)).toEqual({
      x: 262,
      y: 83,
      w: 251,
      h: 77,
      uv: [262.5 / 520, 1 - 159.5 / 405, 250 / 520, 76 / 405],
    });
    expect(atlasSlot(0, grid, { ...twoLines, width: 0.5, height: 0.18 })).toMatchObject({
      x: 2,
      y: 2,
      w: 128,
      h: 46,
    });
  });

  it("centres one or two text lines on the plate", () => {
    const slot = { x: 262, y: 83, w: 251, h: 77, uv: [0, 0, 1, 1] as const };
    const pitch = 1.2 * 0.1 * 256;
    expect(plateText(slot, twoLines)).toEqual([
      { text: "Friedrich-", x: 387.5, y: 121.5 - pitch / 2, maxWidth: 235, fontPixels: 25.6 },
      { text: "Weg", x: 387.5, y: 121.5 + pitch / 2, maxWidth: 235, fontPixels: 25.6 },
    ]);
    expect(plateText(slot, { ...twoLines, lines: ["Weg"], fontSize: 0.07 })).toEqual([
      { text: "Weg", x: 387.5, y: 121.5, maxWidth: 235, fontPixels: 0.07 * 256 },
    ]);
  });
});

describe("street-sign instances", () => {
  it("stacks plates 4 cm apart from 2.5 m and ends the pole at the top plate", () => {
    const one = stackPlates([{ height: 0.18, name: "A" }]);
    expect(one.plates).toEqual([{ height: 0.18, name: "A", centre: 2.5 }]);
    expect(one.poleHeight).toBeCloseTo(2.59, 12);
    const two = stackPlates([{ height: 0.18 }, { height: 0.3 }]);
    expect(two.plates.map(({ centre }) => Number(centre.toFixed(12)))).toEqual([2.5, 2.78]);
    expect(two.poleHeight).toBeCloseTo(2.93, 12);
  });

  it("puts the pole on the supplied ground and both plate faces on its sides", () => {
    const labelA: AtlasLabel = {
      lines: ["A"],
      width: 0.5,
      height: 0.18,
      fontSize: 0.1,
      uv: [0, 0, 0.1, 0.1],
    };
    const labelB: AtlasLabel = { ...twoLines, uv: [0.5, 0.5, 0.2, 0.2] };
    const heightAt = vi.fn((x: number, z: number) => x + z);
    const labelFor = vi.fn((name: string) => (name === "A" ? labelA : labelB));
    const signs = createSignInstances(
      [
        {
          x: 1,
          z: 2,
          plates: [
            { name: "A", heading: 0 },
            { name: "B", heading: Math.PI / 2 },
          ],
        },
      ],
      heightAt,
      labelFor,
    );
    expect(heightAt.mock.calls).toEqual([[1, 2]]);
    expect(labelFor.mock.calls.map(([name]) => name)).toEqual(["A", "B"]);
    expect(signs.map(({ position }) => position)).toEqual([{ x: 1, y: 3, z: 2 }]);

    const pole = signs.flatMap(({ pole }) => pole.elements);
    expect(pole[5]).toBeCloseTo(2.93, 12);
    expect(pole.slice(12, 15).map((v) => Number(v.toFixed(9)))).toEqual([1, 4.465, 2]);

    const faces = signs
      .flatMap((sign) => sign.faces)
      .map(({ matrix, uv }) => ({
        at: matrix.elements.slice(12, 15).map((v) => Number(v.toFixed(9)) + 0),
        xAxis: matrix.elements.slice(0, 3).map((v) => Number(v.toFixed(9)) + 0),
        height: Number(matrix.elements[5].toFixed(9)),
        uv,
      }));
    expect(faces).toEqual([
      { at: [1, 5.5, 2.032], xAxis: [0.5, 0, 0], height: 0.18, uv: labelA.uv },
      { at: [1, 5.5, 1.968], xAxis: [-0.5, 0, 0], height: 0.18, uv: labelA.uv },
      { at: [0.968, 5.78, 2], xAxis: [0, 0, 0.98], height: 0.3, uv: labelB.uv },
      { at: [1.032, 5.78, 2], xAxis: [0, 0, -0.98], height: 0.3, uv: labelB.uv },
    ]);
  });
});
