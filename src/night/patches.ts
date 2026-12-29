// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-075: many squares in one draw call; each has twelve numbers, written anew for each picture. */
import {
  BufferAttribute,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
} from "three";

export type Tint = readonly [red: number, green: number, blue: number];

const NUMBERS = 12;

/** Three vectors of four numbers for each square, under these names. */
export function createPatches(names: readonly [string, string, string], most: number) {
  const geometry = new InstancedBufferGeometry();
  const corners = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
  geometry.setAttribute("position", new BufferAttribute(corners, 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const buffer = new InstancedInterleavedBuffer(new Float32Array(NUMBERS * most), NUMBERS);
  buffer.setUsage(DynamicDrawUsage);
  names.forEach((name, i) => {
    geometry.setAttribute(name, new InterleavedBufferAttribute(buffer, 4, 4 * i));
  });
  let count = 0;
  return {
    geometry,
    get count() {
      return count;
    },
    begin: () => {
      count = 0;
    },
    /** Without a free place nothing happens. */
    add(...numbers: readonly number[]) {
      if (count < most) buffer.array.set(numbers, NUMBERS * count++);
    },
    /** Only the squares of this picture go to the graphics card. */
    end() {
      geometry.instanceCount = count;
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, NUMBERS * count);
      buffer.needsUpdate = true;
    },
  };
}
