// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from "vitest";
import { Matrix4, Vector3 } from "three";
import {
  createSignInstances,
  sameIndices,
  stackPlates,
  visibleSigns,
} from "../../../src/signs/instances";
import type { PlateLabel } from "../../../src/signs/instances";

const round = (values: Iterable<number>) => Array.from(values, (v) => Number(v.toFixed(9)) + 0);
const centre = (matrix: Matrix4) => round(new Vector3().setFromMatrixPosition(matrix).toArray());
const column = (matrix: Matrix4, axis: number) =>
  round(matrix.elements.slice(axis * 4, axis * 4 + 3));

describe("street-sign plate stack", () => {
  it("hangs the first plate 2.75 m up and the second 6 cm below it", () => {
    expect(stackPlates([{ height: 0.18, name: "A" }])).toEqual([
      { height: 0.18, name: "A", centre: 2.66 },
    ]);
    expect(stackPlates([{ height: 0.18 }, { height: 0.3 }]).map((p) => round([p.centre]))).toEqual([
      [2.66],
      [2.36],
    ]);
  });
});

describe("street-sign instances", () => {
  const labelA: PlateLabel = { width: 0.5, height: 0.18, uv: [0, 0, 0.1, 0.1] };
  const labelB: PlateLabel = { width: 0.98, height: 0.3, uv: [0.5, 0.5, 0.2, 0.2] };
  const heightAt = vi.fn((x: number, z: number) => x + z);
  const labelFor = vi.fn((name: string) => (name === "A" ? labelA : labelB));
  const build = () =>
    createSignInstances(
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
    )[0];

  it("reads the ground once and each label in plate order", () => {
    const sign = build();
    expect(heightAt.mock.calls).toEqual([[1, 2]]);
    expect(labelFor.mock.calls.map(([name]) => name)).toEqual(["A", "B"]);
    expect(sign?.position).toEqual({ x: 1, y: 3, z: 2 });
  });

  it("sets a 60 mm pole from 15 cm below ground to 2.8 m and a cap on top", () => {
    const [pole, cap] = build()?.metal ?? [];
    expect(centre(pole ?? new Matrix4())).toEqual([1, 4.325, 2]);
    expect(round([pole?.elements[0] ?? NaN, pole?.elements[5] ?? NaN])).toEqual([0.03, 2.95]);
    expect(centre(cap ?? new Matrix4())).toEqual([1, 5.815, 2]);
    expect(round([cap?.elements[0] ?? NaN, cap?.elements[5] ?? NaN])).toEqual([0.035, 0.03]);
  });

  it("holds each plate pair with two clamps and a strap to each plate", () => {
    const sign = build();
    expect(sign?.metal).toHaveLength(14);
    const parts = (sign?.metal ?? []).slice(2, 8).map((m) => ({
      at: centre(m),
      axis: column(m, 1),
      radius: round([column(m, 0).reduce((sum, v) => sum + v * v, 0) ** 0.5]),
    }));
    // Plate A (heading 0) runs along x, one plate on each side of the pole; the clamps sit
    // 3.5 cm inside its upper and lower edge.
    expect(parts).toEqual([
      { at: [1, 5.715, 2], axis: [0, 0.03, 0], radius: [0.037] },
      { at: [1, 5.715, 2.019], axis: [0, 0, 0.038], radius: [0.007] },
      { at: [1, 5.715, 1.981], axis: [0, 0, -0.038], radius: [0.007] },
      { at: [1, 5.605, 2], axis: [0, 0.03, 0], radius: [0.037] },
      { at: [1, 5.605, 2.019], axis: [0, 0, 0.038], radius: [0.007] },
      { at: [1, 5.605, 1.981], axis: [0, 0, -0.038], radius: [0.007] },
    ]);
  });

  it("turns each plate along its street, one on each side of the pole, text outward", () => {
    const plates = (build()?.plates ?? []).map(({ matrix, size, uv }) => ({
      at: centre(matrix),
      along: column(matrix, 0),
      up: column(matrix, 1),
      size,
      uv,
    }));
    const a = { size: [0.5, 0.18], uv: labelA.uv };
    const b = { size: [0.98, 0.3], uv: labelB.uv };
    expect(plates).toEqual([
      { at: [1, 5.66, 2.048], along: [1, 0, 0], up: [0, 1, 0], ...a },
      { at: [1, 5.66, 1.952], along: [-1, 0, 0], up: [0, 1, 0], ...a },
      { at: [0.952, 5.36, 2], along: [0, 0, 1], up: [0, 1, 0], ...b },
      { at: [1.048, 5.36, 2], along: [0, 0, -1], up: [0, 1, 0], ...b },
    ]);
  });
});

describe("street-sign visibility", () => {
  const signs = [
    { position: { x: 0, y: 0, z: 0 } },
    { position: { x: 150, y: 0, z: 0 } },
    { position: { x: 0, y: 0, z: -150.01 } },
  ];

  it("lists the signs within 150 m of the camera", () => {
    expect(visibleSigns(signs, [{ x: 0, y: 0, z: 0 }])).toEqual([0, 1]);
    expect(visibleSigns(signs, [{ x: 0, y: 0, z: -1 }])).toEqual([0, 2]);
    expect(visibleSigns([], [{ x: 0, y: 0, z: 0 }])).toEqual([]);
  });

  it("lists each sign once that is near any of several cameras, in one order", () => {
    const [red, blue] = [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: -1 },
    ];
    expect(visibleSigns(signs, [red, blue])).toEqual([0, 1, 2]);
    expect(visibleSigns(signs, [blue, red])).toEqual([0, 1, 2]);
    expect(visibleSigns(signs, [{ x: 0, y: 900, z: 0 }, blue])).toEqual([0, 2]);
  });

  it("tells whether two index lists are the same", () => {
    expect(sameIndices([0, 1], [0, 1])).toBe(true);
    expect(sameIndices([0, 1], [0, 2])).toBe(false);
    expect(sameIndices([0, 1], [0])).toBe(false);
    expect(sameIndices([], [])).toBe(true);
  });
});
