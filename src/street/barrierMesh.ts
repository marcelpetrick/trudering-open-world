// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: draws the openings in the fences and hedges. Every piece is one box in the mesh of the
 * street furniture. An opening shortens that box; what stands behind it moves into a spare box at
 * the end of the same mesh. So a break writes a few boxes and adds no draw call.
 */
import type { BufferAttribute, BufferGeometry } from "three";
import type { BarrierPiece, Stretch } from "./barriers";
import type { MeshBuilder } from "./geometry";

/** A box without its bottom (see Furniture.barrier): five faces. */
export const BOX_VERTICES = 20;
export const BOX_INDICES = 30;
const NAMES = ["position", "normal", "color"] as const;

/** Adds empty boxes for createBarrierMesh; call it after everything else is in the mesh. */
export function reserveBoxes(solid: MeshBuilder, count: number) {
  for (let i = 0; i < count; i++) solid.box([0, 0, 0], [0, 0, 0], 0, [0, 0, 0], ["bottom"]);
}

/** Marks a range of vertices for the upload, for every attribute named. */
export function uploadVertices(
  geometry: BufferGeometry,
  names: readonly string[],
  first: number,
  count: number,
) {
  for (const name of names) {
    const attribute = geometry.getAttribute(name) as BufferAttribute;
    attribute.addUpdateRange(first * attribute.itemSize, count * attribute.itemSize);
    attribute.needsUpdate = true;
  }
}

export function createBarrierMesh(
  geometry: BufferGeometry,
  pieces: readonly BarrierPiece[],
  /** The first vertex of the box of each piece. */
  starts: readonly number[],
  spares: number,
) {
  const [position, normal, color] = NAMES.map((name) => geometry.getAttribute(name)) as [
    BufferAttribute,
    BufferAttribute,
    BufferAttribute,
  ];
  const indices = geometry.getIndex()?.count ?? 0;
  const spareVertex = position.count - spares * BOX_VERTICES;
  const spareIndex = indices - spares * BOX_INDICES;
  // The empty boxes are drawn only once they are used.
  geometry.setDrawRange(0, spareIndex);
  let used = 0;
  const free: number[] = [];
  /** The box of a piece as built, and the first vertices of the boxes that show it now. */
  const open = new Map<number, { readonly built: Float32Array; readonly boxes: number[] }>();

  function takeSpare(): number {
    const again = free.pop();
    if (again !== undefined) return again;
    used += 1;
    geometry.setDrawRange(0, spareIndex + used * BOX_INDICES);
    return spareVertex + (used - 1) * BOX_VERTICES;
  }

  /** Writes a box from `from` to `to` metres along its piece; every corner lies at one end. */
  function writeBox(piece: BarrierPiece, built: Float32Array, box: number, stretch?: Stretch) {
    const { a, b, length } = piece;
    const ux = (b[0] - a[0]) / length;
    const uz = (b[1] - a[1]) / length;
    const [from, to] = stretch ?? [0, 0];
    for (let i = 0; i < BOX_VERTICES; i++) {
      const [x = 0, y = 0, z = 0] = built.subarray(i * 3, i * 3 + 3);
      const along = (x - a[0]) * ux + (z - a[1]) * uz;
      const move = along > length / 2 ? to - length : from;
      // A box without a stretch shrinks to a point, so its ends do not show either.
      if (stretch) position.setXYZ(box + i, x + move * ux, y, z + move * uz);
      else position.setXYZ(box + i, a[0], 0, a[1]);
    }
    uploadVertices(geometry, NAMES.slice(0, 1), box, BOX_VERTICES);
  }

  return {
    /** Shows only these stretches of a piece. */
    set(ref: number, standing: readonly Stretch[]) {
      const piece = pieces[ref] as BarrierPiece;
      const first = starts[ref] as number;
      const shown = open.get(ref) ?? {
        built: (position.array as Float32Array).slice(first * 3, (first + BOX_VERTICES) * 3),
        boxes: [first],
      };
      open.set(ref, shown);
      const { built, boxes } = shown;
      while (boxes.length < standing.length) {
        const box = takeSpare();
        for (const attribute of [normal, color]) {
          const { array } = attribute;
          array.copyWithin(box * 3, first * 3, (first + BOX_VERTICES) * 3);
        }
        uploadVertices(geometry, NAMES.slice(1), box, BOX_VERTICES);
        boxes.push(box);
      }
      boxes.forEach((box, i) => writeBox(piece, built, box, standing[i]));
      // The first box stays with its piece; a spare one is free again.
      free.push(...boxes.splice(Math.max(1, standing.length)));
    },
  };
}
