// SPDX-License-Identifier: GPL-3.0-or-later
/** Small woods for the tests of the wild animals (REQ-092). */
import { createCollider, type Point } from "../../../src/game/collision";
import { parsePlaces, type Spot } from "../../../src/wildlife/places";

/** A file as pipeline/wildlife.py writes it: columns, rows, west, north and the edge of a cell. */
export function gridFile(
  [columns, rows, west, north, cell]: readonly [number, number, number, number, number],
  bits: readonly number[],
  magic = "WLD1",
): ArrayBuffer {
  const bytes = new Uint8Array(14 + bits.length);
  bytes.set(new TextEncoder().encode(magic));
  bytes.set(bits, 14);
  const view = new DataView(bytes.buffer);
  view.setUint16(4, columns, true);
  view.setUint16(6, rows, true);
  view.setInt16(8, west, true);
  view.setInt16(10, north, true);
  view.setUint16(12, cell, true);
  return bytes.buffer;
}

/** A wood drawn with "#", 4 m for each sign; its north-west corner is at `corner`. */
export function woodOf(
  rows: readonly string[],
  [west, north] = [0, 0] as readonly [number, number],
) {
  const signs = rows.join("");
  const bits = Array<number>(Math.ceil(signs.length / 8)).fill(0);
  for (let index = 0; index < signs.length; index++) {
    if (signs[index] === "#") bits[index >> 3] = (bits[index >> 3] as number) | (1 << (index & 7));
  }
  const columns = (rows[0] as string).length;
  return parsePlaces(gridFile([columns, rows.length, west, north, 4], bits));
}

/** A square wood round (0, 0) with this many metres to each side (a multiple of 4). */
export const squareWood = (half: number) =>
  woodOf(
    Array.from({ length: half / 2 }, () => "#".repeat(half / 2)),
    [-half, -half],
  );

/** The trunks at these places, and no house. */
export const trunksAt = (...trunks: Point[]) => createCollider([], trunks);

export type Line = readonly [Spot, Spot];

/** Metres from a place to a line. */
export function distanceTo([from, to]: Line, { x, z }: Spot): number {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const share = ((x - from.x) * dx + (z - from.z) * dz) / (dx * dx + dz * dz || 1);
  const along = Math.min(1, Math.max(0, share));
  return Math.hypot(x - from.x - along * dx, z - from.z - along * dz);
}
