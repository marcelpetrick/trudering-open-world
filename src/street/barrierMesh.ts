// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: the fences and hedges in the mesh of the street furniture, and the openings in them.
 * Every piece is one box. An opening shortens that box; what stands behind it moves into a spare
 * box at the end of the same mesh. So a break writes a few boxes and adds no draw call.
 */
import { Float32BufferAttribute, type BufferAttribute, type BufferGeometry } from "three";
import { barrierLook, BOX_INDICES, BOX_VERTICES, writeBarrier } from "./barrierLook";
import type { BarrierPiece, Stretch } from "./barriers";
import type { MeshBuilder } from "./geometry";

const WRITTEN = ["position", "normal", "color", "uv", "barrier"] as const;

/** Adds empty boxes for createBarrierMesh. The spare ones come after everything else. */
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
  groundAt: (x: number, z: number) => number,
) {
  const vertices = geometry.getAttribute("position").count;
  // Everything that is no barrier has a 0 here: the shader leaves it as it is.
  geometry.setAttribute("barrier", new Float32BufferAttribute(new Float32Array(vertices * 4), 4));
  const looks = pieces.map(barrierLook);
  const write = (ref: number, box: number, stretch?: Stretch) => {
    const piece = pieces[ref] as BarrierPiece;
    writeBarrier(geometry, box, piece, looks[ref] as (typeof looks)[number], groundAt, stretch);
  };
  pieces.forEach(({ length }, ref) => write(ref, starts[ref] as number, [0, length]));

  const spareVertex = vertices - spares * BOX_VERTICES;
  const spareIndex = (geometry.getIndex()?.count ?? 0) - spares * BOX_INDICES;
  // The empty boxes are drawn only once they are used.
  geometry.setDrawRange(0, spareIndex);
  let used = 0;
  const free: number[] = [];
  /** The first vertices of the boxes that show a piece that was hit. */
  const open = new Map<number, number[]>();

  function takeSpare(): number {
    const again = free.pop();
    if (again !== undefined) return again;
    used += 1;
    geometry.setDrawRange(0, spareIndex + used * BOX_INDICES);
    return spareVertex + (used - 1) * BOX_VERTICES;
  }

  return {
    /** Shows only these stretches of a piece. */
    set(ref: number, standing: readonly Stretch[]) {
      const boxes = open.get(ref) ?? [starts[ref] as number];
      open.set(ref, boxes);
      while (boxes.length < standing.length) boxes.push(takeSpare());
      boxes.forEach((box, i) => {
        write(ref, box, standing[i]);
        uploadVertices(geometry, WRITTEN, box, BOX_VERTICES);
      });
      // The first box stays with its piece; a spare one is free again.
      free.push(...boxes.splice(Math.max(1, standing.length)));
    },
  };
}
