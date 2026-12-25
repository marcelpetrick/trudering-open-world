// SPDX-License-Identifier: GPL-3.0-or-later
import { InstancedInterleavedBuffer, InstancedMesh } from "three";
import { describe, expect, it } from "vitest";
import { MOST_RANGES, uploadSlots } from "../../src/uploadSlots";

describe("uploadSlots (REQ-073)", () => {
  const attribute = () => new InstancedMesh(undefined, undefined, 1000).instanceMatrix;

  it("joins slots in a row and keeps others apart", () => {
    const matrices = attribute();
    for (const slot of [4, 5, 5, 6, 9]) uploadSlots(matrices, slot);
    expect(matrices.updateRanges).toEqual([
      { start: 64, count: 48 },
      { start: 144, count: 16 },
    ]);
    expect(matrices.version).toBe(5);
  });

  it("counts a slot of a buffer with many attributes as one stride (REQ-077)", () => {
    const buffer = new InstancedInterleavedBuffer(new Float32Array(130), 13);
    uploadSlots(buffer, 2, 3);
    expect([buffer.version, buffer.updateRanges]).toEqual([1, [{ start: 26, count: 39 }]]);
  });

  it("marks a run of slots at once, and nothing for an empty run", () => {
    const matrices = attribute();
    uploadSlots(matrices, 7, 0);
    expect([matrices.version, matrices.updateRanges]).toEqual([0, []]);
    uploadSlots(matrices, 2, 3);
    expect([matrices.version, matrices.updateRanges]).toEqual([1, [{ start: 32, count: 48 }]]);
  });

  it("falls back to one range over all when there are too many", () => {
    const matrices = attribute();
    for (let i = 0; i <= MOST_RANGES; i++) uploadSlots(matrices, 900 - i * 2);
    expect(matrices.updateRanges).toEqual([
      { start: (900 - MOST_RANGES * 2) * 16, count: (MOST_RANGES * 2 + 1) * 16 },
    ]);
  });
});
