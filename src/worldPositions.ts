// SPDX-License-Identifier: GPL-3.0-or-later
import { BufferAttribute, Matrix4, Vector3, type Mesh } from "three";

const STANDING = new Matrix4();

/**
 * The places of all vertices of a mesh in the world: x, y, z in turn. The houses have millions of
 * them and stand at the origin, so they hand out their own numbers. Do not write to them.
 */
export function worldPositions(mesh: Mesh): Float32Array {
  mesh.updateWorldMatrix(true, false);
  const position = mesh.geometry.getAttribute("position");
  const plain = position instanceof BufferAttribute && position.array instanceof Float32Array;
  if (plain && mesh.matrixWorld.equals(STANDING)) return position.array as Float32Array;
  const places = new Float32Array(position.count * 3);
  const place = new Vector3();
  for (let vertex = 0; vertex < position.count; vertex++) {
    place.fromBufferAttribute(position, vertex).applyMatrix4(mesh.matrixWorld);
    place.toArray(places, vertex * 3);
  }
  return places;
}

/** One number for a cell of a square grid, for up to 65,536 cells on each side of the origin. */
export const cellKey = (x: number, z: number) => (x + 65_536) * 131_072 + z + 65_536;
