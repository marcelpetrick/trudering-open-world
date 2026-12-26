// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: the fences and hedges in the mesh of the street furniture, and the openings in them.
 * Every piece is one box. An opening shortens that box; what stands behind it moves into a spare
 * box at the end of the same mesh. So a break writes a few boxes and adds no draw call.
 * REQ-073: the boxes of one square of the map stand side by side, so a picture draws only those in
 * view.
 */
import { Box3, Float32BufferAttribute } from "three";
import type { BufferAttribute, BufferGeometry } from "three";
import { bySquare, cellBox, EVERYWHERE } from "../cullSquares";
import type { DrawRange } from "../look/ranges";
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
  spares: number,
  groundAt: (x: number, z: number) => number,
) {
  const position = geometry.getAttribute("position");
  const vertices = position.count;
  // Everything that is no barrier has a 0 here: the shader leaves it as it is.
  geometry.setAttribute("barrier", new Float32BufferAttribute(new Float32Array(vertices * 4), 4));
  const looks = pieces.map(barrierLook);
  const write = (ref: number, box: number, stretch?: Stretch) => {
    const piece = pieces[ref] as BarrierPiece;
    writeBarrier(geometry, box, piece, looks[ref] as (typeof looks)[number], groundAt, stretch);
  };

  const boxes = pieces.length + spares;
  let nextVertex = vertices - boxes * BOX_VERTICES;
  let start = (geometry.getIndex() as BufferAttribute).count - boxes * BOX_INDICES;
  /** The first vertices of the boxes that show a piece. */
  const shown: number[][] = [];
  const place = (ref: number) => (pieces[ref] as BarrierPiece).a;
  const ranges: DrawRange[] = [
    // The poles of the signs are few and can be knocked away, so they are always drawn.
    { start: 0, count: start, box: EVERYWHERE },
    // A piece is never divided and never leaves its box, so an opening changes no square.
    ...bySquare(pieces.keys(), place).map((refs) => {
      const from = nextVertex;
      for (const ref of refs) {
        shown[ref] = [nextVertex];
        write(ref, nextVertex, [0, (pieces[ref] as BarrierPiece).length]);
        nextVertex += BOX_VERTICES;
      }
      const corners = position.array.subarray(3 * from, 3 * nextVertex);
      const box = cellBox(new Box3().setFromArray(corners));
      const square = { start, count: refs.length * BOX_INDICES, box };
      start += square.count;
      return square;
    }),
  ];
  // The empty boxes are drawn only once they are used, and then always: each can be anywhere.
  const spare = { start, count: 0, box: EVERYWHERE };
  const free: number[] = [];

  function takeSpare(): number {
    const again = free.pop();
    if (again !== undefined) return again;
    spare.count += BOX_INDICES;
    nextVertex += BOX_VERTICES;
    return nextVertex - BOX_VERTICES;
  }

  return {
    /** The parts of the index, for cullRanges. */
    ranges: [...ranges, spare],
    /** Shows only these stretches of a piece. */
    set(ref: number, standing: readonly Stretch[]) {
      const boxes = shown[ref] as number[];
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
