// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Draws only the squares of a large mesh that the camera sees, the nearest first, in one draw call
 * (REQ-073, tech.md B46). three.js gives many ranges of one buffer to the graphics card at once
 * for its BatchedMesh, but that class copies every vertex and looks up a matrix per vertex. A mesh
 * whose parts never move needs neither, so this gives a plain mesh the fields that the renderer
 * reads. The version of three.js is pinned; the tests of the scenes fail if the fields change.
 */
import { Matrix4, type BufferAttribute, type Camera, type Mesh } from "three";
import type { CellBox } from "./cells";

/** A part of the index and the space it fills in the world. `count` may change at any time. */
export interface DrawRange {
  readonly start: number;
  readonly count: number;
  readonly box: CellBox;
}

const projection = new Matrix4();
/** Four numbers x, y, z, w per side of the view: x·X + y·Y + z·Z + w is below 0 out of view. */
const planes = new Float64Array(24);

/** The view that `planes` belong to. */
const view = new Matrix4();
const lens = new Matrix4().set(...(Array(16).fill(NaN) as Parameters<Matrix4["set"]>));

/** The six sides of the view: the last row of the projection plus or minus each of the others. */
function lookThrough({ projectionMatrix, matrixWorldInverse }: Camera): void {
  // All meshes of a picture share one view.
  if (view.equals(matrixWorldInverse) && lens.equals(projectionMatrix)) return;
  view.copy(matrixWorldInverse);
  lens.copy(projectionMatrix);
  const { elements } = projection.multiplyMatrices(projectionMatrix, matrixWorldInverse);
  planes.forEach((_, at) => {
    const side = at >> 2;
    const column = 4 * (at % 4);
    const part = elements[column + (side >> 1)] as number;
    planes[at] = (elements[column + 3] as number) + (side % 2 ? part : -part);
  });
}

/** The distance from `value` to the span from `low` to `high`; 0 inside it. */
export const outside = (value: number, low: number, high: number) =>
  value < low ? low - value : value > high ? value - high : 0;

/** Whether the corner of the box at `at` that lies farthest inside each plane is inside. */
function inView(boxes: Float64Array, at: number): boolean {
  for (let plane = 0; plane < 24; plane += 4) {
    const x = planes[plane] as number;
    const y = planes[plane + 1] as number;
    const z = planes[plane + 2] as number;
    const depth =
      x * (boxes[x > 0 ? at + 3 : at] as number) +
      y * (boxes[y > 0 ? at + 4 : at + 1] as number) +
      z * (boxes[z > 0 ? at + 5 : at + 2] as number);
    if (depth + (planes[plane + 3] as number) < 0) return false;
  }
  return true;
}

/** Squares per block. They lie side by side on the map, because sortByCell sorts them so. */
const BLOCK = 16;

/** One box around each block of boxes. */
function blocksOf(ranges: readonly DrawRange[]): Float64Array {
  const blocks: number[] = [];
  for (let first = 0; first < ranges.length; first += BLOCK) {
    const part = ranges.slice(first, first + BLOCK);
    const sides = (side: number) => part.map(({ box }) => box[side] as number);
    blocks.push(...[0, 1, 2].map((side) => Math.min(...sides(side))));
    blocks.push(...[3, 4, 5].map((side) => Math.max(...sides(side))));
  }
  return Float64Array.from(blocks);
}

/**
 * From here on `mesh` draws `ranges` only. Those beyond `reach` metres on the ground are left out.
 * All meshes together have some thousand squares, so each picture tests whole blocks of them first,
 * the boxes lie in one array, and nothing new is made.
 */
export function cullRanges(mesh: Mesh, ranges: readonly DrawRange[], reach = Infinity): void {
  const bytes = (mesh.geometry.index as BufferAttribute).array.BYTES_PER_ELEMENT;
  const boxes = Float64Array.from(ranges.flatMap(({ box }) => box));
  const blocks = blocksOf(ranges);
  const away = new Float64Array(ranges.length);
  const batch = {
    isBatchedMesh: true,
    _multiDrawStarts: new Int32Array(ranges.length),
    _multiDrawCounts: new Int32Array(ranges.length),
    _multiDrawCount: 0,
    _colorsTexture: null,
  };
  const drawn = Object.assign(mesh, batch);
  const seen: number[] = [];
  const nearestFirst = (a: number, b: number) => (away[a] as number) - (away[b] as number);

  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    lookThrough(camera);
    const eyeX = camera.matrixWorld.elements[12];
    const eyeZ = camera.matrixWorld.elements[14];
    /** The square of the distance on the ground; Infinity for a box that is not drawn. */
    const distance = (list: Float64Array, at: number) => {
      const x = outside(eyeX, list[at] as number, list[at + 3] as number);
      const z = outside(eyeZ, list[at + 2] as number, list[at + 5] as number);
      const square = x * x + z * z;
      return square <= reach * reach && inView(list, at) ? square : Infinity;
    };
    seen.length = 0;
    for (let block = 0; 6 * block < blocks.length; block++) {
      if (distance(blocks, 6 * block) === Infinity) continue;
      const end = Math.min(ranges.length, BLOCK * (block + 1));
      for (let place = BLOCK * block; place < end; place++) {
        const square = distance(boxes, 6 * place);
        if (square === Infinity || (ranges[place] as DrawRange).count === 0) continue;
        away[place] = square;
        seen.push(place);
      }
    }
    // What is near hides what is behind it.
    seen.sort(nearestFirst);
    seen.forEach((place, slot) => {
      const { start, count } = ranges[place] as DrawRange;
      drawn._multiDrawStarts[slot] = start * bytes;
      drawn._multiDrawCounts[slot] = count;
    });
    drawn._multiDrawCount = seen.length;
  };
}
