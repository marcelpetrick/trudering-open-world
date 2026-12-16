// SPDX-License-Identifier: GPL-3.0-or-later
// Shared test data: the roads file written by the Python encoder (tests/pipeline/test_roads.py
// checks that the file matches the encoder) and a bumpy terrain that covers it.
import { readFileSync } from "node:fs";
import { parseTerrain, type HeightField } from "../../../src/game/terrainHeight";

export function fixtureBuffer(): ArrayBuffer {
  const bytes = readFileSync(new URL("../../fixtures/roads_t_junction.bin", import.meta.url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

/** 61 x 61 vertices, 2 m apart, from -60 m to 60 m, with heights that vary per vertex. */
export function bumpyField(): HeightField {
  const size = 61;
  const data = new DataView(new ArrayBuffer(size * size * 2));
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      data.setUint16(2 * (row * size + col), 1000 + ((col * 7 + row * 13) % 50), true);
    }
  }
  return parseTerrain(
    { width: size, height: size, step: 2, xMin: -60, zMin: -60, heightUnit: 0.01 },
    data.buffer,
  );
}
