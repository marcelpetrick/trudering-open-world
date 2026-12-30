// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: the points and triangles of a patch of the ground. Which points it has and how its triangles
 * join them follows from its squares and levels alone. That is most of the work, so it is done once for
 * each size of patch: its form. A new patch then only reads its heights, in small steps, as it is made
 * while somebody drives.
 */
import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from "three";
import type { HeightField } from "../game/terrainHeight";
import type { Steps } from "../guard/steps";
import type { Patch } from "./format2";
import type { DrawRange } from "./ranges";

/** What all patches with the same squares and levels share. */
interface PatchForm {
  /**
   * Two places in the heights around the patch for each point. They are the same for a point of the
   * grid. The middle of a coarse cell lies between the south-west and the north-east corner.
   */
  readonly ends: Int32Array;
  readonly index: BufferAttribute;
  /** The part of the index of each square: all squares of the first level, then of the next one. */
  readonly parts: readonly Pick<DrawRange, "start" | "count">[];
}
/** The forms made so far. */
export type PatchForms = Map<string, PatchForm>;

/** The heights of a patch have one more point on each side, for the slope at its edges. */
const RIM = 1;

/** Grid columns used by a level that keeps every `stride`-th one and both edges of a square. */
function lines(first: number, count: number, stride: number): number[] {
  const points: number[] = [];
  for (let offset = 0; offset < count; offset += stride) points.push(first + offset);
  points.push(first + count);
  return points;
}

/** The smallest patch around all squares. */
function around(squares: readonly Patch[]): Patch {
  const col = Math.min(...squares.map((square) => square.col));
  const row = Math.min(...squares.map((square) => square.row));
  return {
    ...{ col, row },
    cols: Math.max(...squares.map((square) => square.col + square.cols)) - col,
    rows: Math.max(...squares.map((square) => square.row + square.rows)) - row,
  };
}

/**
 * The form of squares whose columns and rows count from the corner of the patch. Coarser levels retain
 * the full terrain samples along the perimeter of a square, so neighbours at different levels meet at
 * the same heights.
 */
function createForm(squares: readonly Patch[], strides: readonly number[]): PatchForm {
  const { cols: wide, rows: deep } = around(squares);
  const across = wide + 1 + 2 * RIM;
  const ends: number[] = [];
  const addPoint = (from: number, to: number) => ends.push(from, to) / 2 - 1;
  const placeOf = (c: number, r: number) => (r + RIM) * across + c + RIM;
  /** The number of each point of the grid, or -1. */
  const known = new Int32Array(across * (deep + 1 + 2 * RIM)).fill(-1);
  const sample = (c: number, r: number) => {
    const place = placeOf(c, r);
    const point = known[place] as number;
    return point >= 0 ? point : (known[place] = addPoint(place, place));
  };
  const index: number[] = [];
  const addSquare = (square: Patch, stride: number) => {
    const cols = lines(square.col, square.cols, stride);
    const rows = lines(square.row, square.rows, stride);
    for (const r of rows) for (const c of cols) sample(c, r);
    for (let row = 0; row < rows.length - 1; row++) {
      for (let col = 0; col < cols.length - 1; col++) {
        const c0 = cols[col] as number;
        const c1 = cols[col + 1] as number;
        const r0 = rows[row] as number;
        const r1 = rows[row + 1] as number;
        const northWest = sample(c0, r0);
        const southWest = sample(c0, r1);
        const northEast = sample(c1, r0);
        const southEast = sample(c1, r1);
        if (
          stride === 1 ||
          (row > 0 && col > 0 && row < rows.length - 2 && col < cols.length - 2)
        ) {
          index.push(northWest, southWest, northEast, southWest, southEast, northEast);
          continue;
        }
        const perimeter = [northWest];
        if (col === 0) for (let r = r0 + 1; r < r1; r++) perimeter.push(sample(c0, r));
        perimeter.push(southWest);
        if (row === rows.length - 2) {
          for (let c = c0 + 1; c < c1; c++) perimeter.push(sample(c, r1));
        }
        perimeter.push(southEast);
        if (col === cols.length - 2) {
          for (let r = r1 - 1; r > r0; r--) perimeter.push(sample(c1, r));
        }
        perimeter.push(northEast);
        if (row === 0) for (let c = c1 - 1; c > c0; c--) perimeter.push(sample(c, r0));
        // The midpoint lies on the original SW–NE diagonal. Its triangles share every fine edge.
        const mid = addPoint(placeOf(c0, r1), placeOf(c1, r0));
        perimeter.push(northWest);
        for (let side = 0; side < perimeter.length - 1; side++) {
          index.push(perimeter[side] as number, perimeter[side + 1] as number, mid);
        }
      }
    }
  };
  const parts = strides.flatMap((stride) =>
    squares.map((square) => {
      const start = index.length;
      addSquare(square, stride);
      return { start, count: index.length - start };
    }),
  );
  const shared = new BufferGeometry().setIndex(index).index as BufferAttribute;
  return { ends: Int32Array.from(ends), index: shared, parts };
}

/** So many points are worked out in one step. The finest level of a patch has about 35,000. */
const SHARE = 4096;

/** Does work from 0 up to `count` in steps of `share`. */
function* inShares(count: number, share: number, work: (from: number, to: number) => void) {
  for (let from = 0; from < count; from += share) {
    work(from, Math.min(count, from + share));
    yield;
  }
}

/** The ground at each point of a patch and its rim: the heights, and the directions that it faces. */
function* groundOf(field: HeightField, { col, row, cols, rows }: Patch) {
  const { width, height, step, heightUnit } = field.grid;
  const [across, down] = [cols + 1 + 2 * RIM, rows + 1 + 2 * RIM];
  const share = Math.ceil(SHARE / across);
  // Beside the edge of the world the edge goes on.
  const inside = (line: number, size: number) => Math.min(size - 1, Math.max(0, line));
  const heights = new Float64Array(across * down);
  yield* inShares(down, share, (from, to) => {
    let place = from * across;
    for (let r = row - RIM + from; r < row - RIM + to; r++) {
      const line = inside(r, height) * width;
      for (let c = col - RIM; c <= col + cols + RIM; c++, place++) {
        heights[place] = field.data.getInt16(2 * (line + inside(c, width)), true) * heightUnit;
      }
    }
  });
  const facing = new Float64Array(3 * across * down);
  yield* inShares(rows + 1, share, (from, to) => {
    for (let r = row + from; r < row + to; r++) {
      const apartZ = (inside(r + 1, height) - inside(r - 1, height)) * step;
      let place = (r - row + RIM) * across + RIM;
      for (let c = col; c <= col + cols; c++, place++) {
        const apartX = (inside(c + 1, width) - inside(c - 1, width)) * step;
        const west = heights[place - 1] as number;
        const north = heights[place - across] as number;
        const x = (west - (heights[place + 1] as number)) / apartX;
        const z = (north - (heights[place + across] as number)) / apartZ;
        const length = Math.sqrt(x * x + z * z + 1);
        facing[3 * place] = x / length;
        facing[3 * place + 1] = 1 / length;
        facing[3 * place + 2] = z / length;
      }
    }
  });
  return { heights, facing, across };
}

/** The form of these squares and levels, made on the first call for it. */
export function formOf(
  squares: readonly Patch[],
  strides: readonly number[],
  forms: PatchForms,
): PatchForm {
  const { col: west, row: top } = around(squares);
  const places = squares.map(({ col, row, cols, rows }) => {
    return { col: col - west, row: row - top, cols, rows };
  });
  const name = JSON.stringify([places.map((place) => Object.values(place)), strides]);
  const form = forms.get(name) ?? createForm(places, strides);
  forms.set(name, form);
  return form;
}

/**
 * Geometry of one or more squares of the grid in one level per stride, in metres from `middle`, made in
 * steps. Its groups are the parts of the index: all squares of the first stride, then those of the next
 * one. All parts share their points, and all patches with a form of `forms` share its index.
 */
export function* patchSteps(
  field: HeightField,
  squares: readonly Patch[],
  strides: readonly number[],
  forms: PatchForms = new Map(),
  middle = { x: 0, z: 0 },
): Steps<BufferGeometry> {
  const { width, height, step, xMin, zMin } = field.grid;
  const patch = around(squares);
  const { ends, index, parts } = formOf(squares, strides, forms);
  const { heights, facing, across } = yield* groundOf(field, patch);
  const count = ends.length / 2;
  const [positions, normals] = [new Float32Array(3 * count), new Float32Array(3 * count)];
  const uvs = new Float32Array(2 * count);
  const [west, top] = [patch.col - RIM, patch.row - RIM];
  let [low, high] = [Infinity, -Infinity];
  yield* inShares(count, SHARE, (first, end) => {
    for (let point = first; point < end; point++) {
      const from = ends[2 * point] as number;
      const to = ends[2 * point + 1] as number;
      const c = west + ((from % across) + (to % across)) / 2;
      const r = top + (Math.floor(from / across) + Math.floor(to / across)) / 2;
      const at = 3 * point;
      positions[at] = xMin + c * step - middle.x;
      positions[at + 1] = ((heights[from] as number) + (heights[to] as number)) / 2;
      positions[at + 2] = zMin + r * step - middle.z;
      const x = (facing[3 * from] as number) + (facing[3 * to] as number);
      const y = (facing[3 * from + 1] as number) + (facing[3 * to + 1] as number);
      const z = (facing[3 * from + 2] as number) + (facing[3 * to + 2] as number);
      const length = Math.sqrt(x * x + y * y + z * z);
      normals[at] = x / length;
      normals[at + 1] = y / length;
      normals[at + 2] = z / length;
      uvs[2 * point] = c / (width - 1);
      uvs[2 * point + 1] = 1 - r / (height - 1);
      low = Math.min(low, positions[at + 1] as number);
      high = Math.max(high, positions[at + 1] as number);
    }
  });
  // The sphere of computeBoundingSphere, which would look at all points in one go.
  const centre = new Vector3(
    xMin + (patch.col + patch.cols / 2) * step - middle.x,
    (low + high) / 2,
    zMin + (patch.row + patch.rows / 2) * step - middle.z,
  );
  let farthest = 0;
  yield* inShares(count, SHARE, (first, end) => {
    for (let at = 3 * first; at < 3 * end; at += 3) {
      const x = (positions[at] as number) - centre.x;
      const y = (positions[at + 1] as number) - centre.y;
      const z = (positions[at + 2] as number) - centre.z;
      farthest = Math.max(farthest, x * x + y * y + z * z);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setIndex(index);
  for (const { start, count: corners } of parts) geometry.addGroup(start, corners);
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
  geometry.boundingSphere = new Sphere(centre, Math.sqrt(farthest));
  return geometry;
}
