// SPDX-License-Identifier: GPL-3.0-or-later
import { vertexHeight, type HeightField } from "../game/terrainHeight";
import type { EdgeRun, RoadMesh } from "./format";

/** Vertex positions (x, y, z) and triangle indices of draped road geometry. */
export interface Draped {
  positions: Float32Array;
  indices: Uint32Array;
  /** Distance along the edge run for each vertex (faces only), for the texture. */
  along?: Float32Array;
  /** Offset across the road and half width for each vertex (asphalt only), see RoadMesh. */
  across?: Float32Array;
}

/** Maximum vertical error in metres, relative to the terrain plus the requested lift. */
export const DRAPE_TOLERANCE = { above: 0.02, below: 0.01 };
export const EXACT = { above: 1e-8, below: 1e-8 };
/** Shared edges keep the terrain profile to avoid daylight between adjacent triangles. */
const EDGE_ERROR = 0.00005;

const get = (values: ArrayLike<number>, index: number) => values[index] ?? 0;
const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/**
 * Height of the terrain triangle at (x, z). Each cell is split along its diagonal from the
 * south-west to the north-east corner, as in three.js PlaneGeometry, so this is the height
 * of the drawn terrain. Outside the grid the edge holds.
 */
export function terrainTriangleHeight(field: HeightField, x: number, z: number): number {
  const { width, height, step, xMin, zMin } = field.grid;
  const at = (i: number, j: number) => vertexHeight(field, i, j);
  const col = clamp((x - xMin) / step, 0, width - 1);
  const row = clamp((z - zMin) / step, 0, height - 1);
  const i = Math.min(Math.floor(col), width - 2);
  const j = Math.min(Math.floor(row), height - 2);
  const u = col - i;
  const v = row - j;
  const nw = at(i, j);
  const ne = at(i + 1, j);
  const sw = at(i, j + 1);
  const se = at(i + 1, j + 1);
  return u + v <= 1
    ? nw + u * (ne - nw) + v * (sw - nw)
    : se + (1 - u) * (sw - se) + (1 - v) * (ne - se);
}

/** Keeps the part of the polygon (x, z, then other values) where a * x + b * z <= c. */
function clip(polygon: number[], size: number, a: number, b: number, c: number): number[] {
  const out: number[] = [];
  const count = polygon.length / size;
  for (let k = 0; k < count; k++) {
    const p = size * k;
    const q = size * ((k + 1) % count);
    const dp = a * get(polygon, p) + b * get(polygon, p + 1) - c;
    const dq = a * get(polygon, q) + b * get(polygon, q + 1) - c;
    if (dp <= 0) out.push(...polygon.slice(p, p + size));
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) {
      const t = dp / (dp - dq);
      for (let axis = 0; axis < size; axis++) {
        out.push(get(polygon, p + axis) + t * (get(polygon, q + axis) - get(polygon, p + axis)));
      }
    }
  }
  return out;
}

/** The inclusive rectangle of terrain cells under the polygon. */
function cellsUnder({ grid }: HeightField, xs: number[], zs: number[]) {
  const { width, height, step, xMin, zMin } = grid;
  return {
    i0: Math.max(0, Math.floor((Math.min(...xs) - xMin) / step)),
    i1: Math.min(width - 2, Math.floor((Math.max(...xs) - xMin) / step)),
    j0: Math.max(0, Math.floor((Math.min(...zs) - zMin) / step)),
    j1: Math.min(height - 2, Math.floor((Math.max(...zs) - zMin) / step)),
  };
}

class Builder {
  positions: number[] = [];
  indices: number[] = [];
  across: number[] = [];
  private known = new Map<string, number>();

  constructor(private readonly field: HeightField) {}

  /** Adds (x, z, lift, ...) at the ground height plus the lift; equal vertices are shared. */
  vertex(corner: number[]): number {
    const key = corner.map(Math.fround).join(" ");
    const found = this.known.get(key);
    if (found !== undefined) return found;
    const [x = 0, z = 0, lift = 0, ...rest] = corner;
    const index = this.positions.length / 3;
    this.positions.push(x, terrainTriangleHeight(this.field, x, z) + lift, z);
    this.across.push(...rest);
    this.known.set(key, index);
    return index;
  }

  triangle(a: number[], b: number[], c: number[]) {
    // The final buffers store x/z as float32. Reject triangles that collapse at that precision.
    const [ax, az, bx, bz, cx, cz] = [
      get(a, 0),
      get(a, 1),
      get(b, 0),
      get(b, 1),
      get(c, 0),
      get(c, 1),
    ].map(Math.fround) as [number, number, number, number, number, number];
    if ((bx - ax) * (cz - az) - (bz - az) * (cx - ax) < -1e-10) {
      this.indices.push(this.vertex(a), this.vertex(b), this.vertex(c));
    }
  }

  result(withAcross: boolean): Draped {
    const draped: Draped = {
      positions: new Float32Array(this.positions),
      indices: new Uint32Array(this.indices),
    };
    if (withAcross) draped.across = new Float32Array(this.across);
    return draped;
  }
}

/** Terrain polygons cut by the road triangle. Their corners bound the vertical error. */
function terrainPieces(triangle: number[], size: number, field: HeightField): number[][] {
  const xs = [0, 1, 2].map((k) => get(triangle, k * size));
  const zs = [0, 1, 2].map((k) => get(triangle, k * size + 1));
  const { step, xMin, zMin } = field.grid;
  const { i0, i1, j0, j1 } = cellsUnder(field, xs, zs);
  const pieces: number[][] = [];
  for (let j = j0; j <= j1; j++) {
    const z0 = zMin + j * step;
    const strip = clip(clip(triangle, size, 0, -1, -z0), size, 0, 1, z0 + step);
    for (let i = i0; i <= i1; i++) {
      const x0 = xMin + i * step;
      const cell = clip(clip(strip, size, -1, 0, -x0), size, 1, 0, x0 + step);
      if (cell.length < 3 * size) continue;
      const diagonal = x0 + z0 + step;
      for (const piece of [clip(cell, size, 1, 1, diagonal), clip(cell, size, -1, -1, -diagonal)]) {
        if (piece.length >= 3 * size) pieces.push(piece);
      }
    }
  }
  return pieces;
}

/** A terrain triangle and a road plane differ most at a corner of their intersection. */
function bendCount(
  triangle: number[],
  size: number,
  pieces: number[][],
  field: HeightField,
  tolerance: typeof DRAPE_TOLERANCE,
  limit: number,
): number {
  const [ax, az, bx, bz, cx, cz] = [0, 1, size, size + 1, 2 * size, 2 * size + 1].map((k) =>
    get(triangle, k),
  ) as [number, number, number, number, number, number];
  const det = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  if (det >= -1e-12) return 0;
  const a = terrainTriangleHeight(field, ax, az);
  const b = terrainTriangleHeight(field, bx, bz) - a;
  const c = terrainTriangleHeight(field, cx, cz) - a;
  const dx = (b * (cz - az) - c * (bz - az)) / det;
  const dz = ((bx - ax) * c - (cx - ax) * b) / det;
  const edges = [
    [ax, az, bx, bz],
    [bx, bz, cx, cz],
    [cx, cz, ax, az],
  ].map(([px = 0, pz = 0, qx = 0, qz = 0]) => ({ px, pz, dx: qx - px, dz: qz - pz }));
  let bends = 0;
  for (const piece of pieces) {
    for (let k = 0; k < piece.length; k += size) {
      const x = get(piece, k);
      const z = get(piece, k + 1);
      const error = a + dx * (x - ax) + dz * (z - az) - terrainTriangleHeight(field, x, z);
      const onEdge =
        Math.abs(error) > EDGE_ERROR &&
        edges.some(
          ({ px, pz, dx, dz }) =>
            Math.abs(dx * (z - pz) - dz * (x - px)) <= 1e-7 * Math.hypot(dx, dz),
        );
      if (onEdge || error > tolerance.above + 1e-8 || error < -tolerance.below - 1e-8) {
        bends++;
        if (bends > limit) return bends;
        break;
      }
    }
  }
  return bends;
}

/** Bisect on a grid line if possible; inside one cell the diagonal is the only bend. */
function drapeTriangle(
  triangle: number[],
  size: number,
  field: HeightField,
  out: Builder,
  tolerance: typeof DRAPE_TOLERANCE,
) {
  const { step, xMin, zMin } = field.grid;
  const xs = [0, 1, 2].map((k) => get(triangle, k * size));
  const zs = [0, 1, 2].map((k) => get(triangle, k * size + 1));
  const pieces = terrainPieces(triangle, size, field);
  if (!pieces.length) return;
  const fan = (polygon: number[], emit: (a: number[], b: number[], c: number[]) => void) => {
    const a = polygon.slice(0, size);
    for (let k = size; k < polygon.length - size; k += size) {
      emit(a, polygon.slice(k, k + size), polygon.slice(k + size, k + 2 * size));
    }
  };
  // Dense bends are cheaper to cut directly on the terrain than to subdivide into many fans.
  const sparseLimit = Math.max(2, Math.floor(pieces.length / 6));
  const bends = bendCount(triangle, size, pieces, field, tolerance, sparseLimit);
  if (bends === 0) {
    fan(triangle, (a, b, c) => out.triangle(a, b, c));
    return;
  }
  if (pieces.length > 8 && (bends <= sparseLimit || pieces.length > 48)) {
    const splits = [
      [xs, xMin, 1, 0],
      [zs, zMin, 0, 1],
    ] as const;
    const candidates = splits.flatMap(([values, start, x, z]) => {
      const lo = Math.min(...values);
      const hi = Math.max(...values);
      const line = start + Math.round(((lo + hi) / 2 - start) / step) * step;
      return line > lo + 1e-8 && line < hi - 1e-8 ? [{ x, z, line, span: hi - lo }] : [];
    });
    const split = candidates.sort((a, b) => b.span - a.span)[0];
    if (split) {
      const { x, z, line } = split;
      for (const polygon of [
        clip(triangle, size, x, z, line),
        clip(triangle, size, -x, -z, -line),
      ]) {
        fan(polygon, (a, b, c) => drapeTriangle([...a, ...b, ...c], size, field, out, tolerance));
      }
      return;
    }
  }
  for (const piece of pieces) fan(piece, (a, b, c) => out.triangle(a, b, c));
}

/** Drapes road triangles without changing the measured terrain grid. */
export function drapeMesh(mesh: RoadMesh, field: HeightField, tolerance = DRAPE_TOLERANCE): Draped {
  const out = new Builder(field);
  const { positions, lifts, indices, across } = mesh;
  const { xMin, zMin, width, height, step } = field.grid;
  const size = across ? 5 : 3;
  for (let t = 0; t < indices.length; t += 3) {
    const triangle: number[] = [];
    for (let k = 0; k < 3; k++) {
      const v = get(indices, t + k);
      triangle.push(get(positions, 2 * v), get(positions, 2 * v + 1), get(lifts, v));
      if (across) triangle.push(get(across, 2 * v), get(across, 2 * v + 1));
    }
    const rows = clip(clip(triangle, size, 0, -1, -zMin), size, 0, 1, zMin + (height - 1) * step);
    const inside = clip(clip(rows, size, -1, 0, -xMin), size, 1, 0, xMin + (width - 1) * step);
    for (let k = size; k < inside.length - size; k += size) {
      drapeTriangle(
        [...inside.slice(0, size), ...inside.slice(k, k + 2 * size)],
        size,
        field,
        out,
        tolerance,
      );
    }
  }
  return out.result(across !== undefined);
}

/**
 * Parameters t (0 < t < 1) where the segment p-q crosses the edge or the diagonal of a
 * terrain cell. The height is linear in between these samples.
 */
function crossings(field: HeightField, px: number, pz: number, qx: number, qz: number): number[] {
  const found: number[] = [];
  const dx = qx - px;
  const dz = qz - pz;
  const { step, xMin, zMin } = field.grid;
  const { i0, i1, j0, j1 } = cellsUnder(field, [px, qx], [pz, qz]);
  if (dx) for (let i = i0 + 1; i <= i1; i++) found.push((xMin + i * step - px) / dx);
  if (dz) for (let j = j0 + 1; j <= j1; j++) found.push((zMin + j * step - pz) / dz);
  if (dx + dz)
    for (let k = i0 + j0 + 1; k <= i1 + j1 + 1; k++) {
      found.push((xMin + zMin + k * step - px - pz) / (dx + dz));
    }
  const length = Math.hypot(dx, dz);
  const margin = 1e-6 / length;
  const sorted = found.filter((t) => t > margin && t < 1 - margin).sort((a, b) => a - b);
  return sorted.filter((t, k) => k === 0 || (t - get(sorted, k - 1)) * length > 1e-6);
}

/**
 * Vertical faces along the edge runs: each point gets a top and a bottom vertex (in that
 * order), subdivided where interpolation would exceed the terrain error tolerance.
 */
export function drapeEdges(
  runs: readonly EdgeRun[],
  field: HeightField,
  tolerance = DRAPE_TOLERANCE,
): Draped & { along: Float32Array } {
  const positions: number[] = [];
  const indices: number[] = [];
  const along: number[] = [];
  for (const run of runs) {
    const points: number[] = [];
    for (let k = 0; k + 1 < run.tops.length; k++) {
      const [px, pz, qx, qz] = [0, 1, 2, 3].map((n) => get(run.points, 2 * k + n)) as [
        number,
        number,
        number,
        number,
      ];
      if (px === qx && pz === qz) continue;
      const pt = get(run.tops, k);
      const qt = get(run.tops, k + 1);
      const at = (t: number) =>
        terrainTriangleHeight(field, px + t * (qx - px), pz + t * (qz - pz));
      const samples = [0, ...crossings(field, px, pz, qx, qz), 1];
      const heights = samples.map(at);
      const add = (first: number, last: number) => {
        const start = get(samples, first);
        const end = get(samples, last);
        const low = get(heights, first);
        const rise = get(heights, last) - low;
        let worst = 0;
        let split = first;
        for (let s = first + 1; s < last; s++) {
          const error = low + rise * ((get(samples, s) - start) / (end - start)) - get(heights, s);
          const excess = Math.max(
            error - Math.min(tolerance.above, EDGE_ERROR),
            -error - Math.min(tolerance.below, EDGE_ERROR),
          );
          if (excess > worst + 1e-8) {
            worst = excess;
            split = s;
          }
        }
        if (split === first) {
          points.push(px + start * (qx - px), pz + start * (qz - pz), pt + start * (qt - pt));
        } else {
          add(first, split);
          add(split, last);
        }
      };
      add(0, samples.length - 1);
      points.push(qx, qz, qt);
    }
    // Drop repeated points: each segment adds its end, the next one its start.
    const unique: number[] = [];
    for (let k = 0; k < points.length; k += 3) {
      const n = unique.length;
      if (n && unique[n - 3] === points[k] && unique[n - 2] === points[k + 1]) continue;
      unique.push(get(points, k), get(points, k + 1), get(points, k + 2));
    }
    if (unique.length < 6) continue;
    const base = positions.length / 3;
    let distance = 0;
    for (let k = 0; k < unique.length; k += 3) {
      const x = get(unique, k);
      const z = get(unique, k + 1);
      if (k) distance += Math.hypot(x - get(unique, k - 3), z - get(unique, k - 2));
      const ground = terrainTriangleHeight(field, x, z);
      const topY = Math.fround(ground + get(unique, k + 2));
      const bottomY = Math.fround(ground + run.bottom);
      positions.push(x, topY, z, x, bottomY, z);
      along.push(distance, distance);
      if (k) {
        const top = base + (2 * k) / 3;
        const bottom = top + 1;
        // A flush endpoint has no vertical edge and contributes no triangle.
        if (topY > bottomY) indices.push(bottom - 2, bottom, top);
        if (get(positions, 3 * (top - 2) + 1) > get(positions, 3 * (bottom - 2) + 1)) {
          indices.push(bottom - 2, top, top - 2);
        }
      }
    }
  }
  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    along: new Float32Array(along),
  };
}
