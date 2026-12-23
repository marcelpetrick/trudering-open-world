// SPDX-License-Identifier: GPL-3.0-or-later
// The road batches as plain arrays. This runs in the road worker, so nothing here may import
// Three.js: the worker would carry a second copy of the library (docs/perf.md).
import type { HeightField } from "../game/terrainHeight";
import type { RoadBatch } from "./batches";
import { drapeEdges, drapeMesh, type Draped } from "./drape";
import type { EdgeRun, RoadData, RoadMaterial, RoadMesh } from "./format";
import { ROAD_FADE, ROAD_MATERIALS } from "./materials";

type Vector = [number, number, number];

/** Unit normals per vertex, each the sum over its triangles weighted by their area. */
function vertexNormals(positions: Float32Array, index: Uint16Array | Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  const p = (i: number) => positions[i] as number;
  const n = (i: number) => normals[i] as number;
  const add = (vertex: number, x: number, y: number, z: number) => {
    normals[vertex] = n(vertex) + x;
    normals[vertex + 1] = n(vertex + 1) + y;
    normals[vertex + 2] = n(vertex + 2) + z;
  };
  for (let i = 0; i < index.length; i += 3) {
    const a = 3 * (index[i] as number);
    const b = 3 * (index[i + 1] as number);
    const c = 3 * (index[i + 2] as number);
    const cx = p(c) - p(b);
    const cy = p(c + 1) - p(b + 1);
    const cz = p(c + 2) - p(b + 2);
    const ax = p(a) - p(b);
    const ay = p(a + 1) - p(b + 1);
    const az = p(a + 2) - p(b + 2);
    const x = cy * az - cz * ay;
    const y = cz * ax - cx * az;
    const z = cx * ay - cy * ax;
    add(a, x, y, z);
    add(b, x, y, z);
    add(c, x, y, z);
  }
  for (let i = 0; i < normals.length; i += 3) {
    const scale = 1 / (Math.sqrt(n(i) ** 2 + n(i + 1) ** 2 + n(i + 2) ** 2) || 1);
    for (let k = i; k < i + 3; k++) normals[k] = n(k) * scale;
  }
  return normals;
}

/** The centre of the bounding box and the distance of the farthest vertex from it. */
function boundingSphere(positions: Float32Array): RoadBatch["sphere"] {
  const low: Vector = [Infinity, Infinity, Infinity];
  const high: Vector = [-Infinity, -Infinity, -Infinity];
  positions.forEach((value, i) => {
    const axis = (i % 3) as 0 | 1 | 2;
    low[axis] = Math.min(low[axis], value);
    high[axis] = Math.max(high[axis], value);
  });
  const [x, y, z] = low.map((value, axis) => (value + (high[axis] as number)) * 0.5) as Vector;
  let farthest = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const dx = x - (positions[i] as number);
    const dy = y - (positions[i + 1] as number);
    const dz = z - (positions[i + 2] as number);
    farthest = Math.max(farthest, dx * dx + dy * dy + dz * dz);
  }
  return [x, y, z, Math.sqrt(farthest)];
}

/** Largest vertex number that fits a 16-bit index; Three.js keeps 65535 free as well. */
const SHORT_INDEX = 65_534;

/** Draped pieces of one material with their texture coordinates, joined into one batch. */
class Joined {
  positions: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];
  across: number[] = [];
  hasAcross = false;

  add(draped: Draped, uv: (vertex: number) => [number, number]) {
    const base = this.positions.length / 3;
    for (const value of draped.positions) this.positions.push(value);
    for (let v = 0; v < draped.positions.length / 3; v++) this.uvs.push(...uv(v));
    for (const index of draped.indices) this.indices.push(base + index);
    // Pieces without the offset across the road get 0 and 0, as walking asphalt has.
    const across = draped.across ?? new Float32Array((2 * draped.positions.length) / 3);
    for (const value of across) this.across.push(value);
    this.hasAcross ||= draped.across !== undefined;
  }

  batch(material: RoadMaterial): RoadBatch {
    const positions = new Float32Array(this.positions);
    const long = positions.length / 3 - 1 > SHORT_INDEX;
    const index = long ? new Uint32Array(this.indices) : new Uint16Array(this.indices);
    return {
      material,
      index,
      positions,
      normals: vertexNormals(positions, index),
      uv: new Float32Array(this.uvs),
      across: this.hasAcross ? new Float32Array(this.across) : undefined,
      sphere: boundingSphere(positions),
    };
  }
}

/**
 * Road surfaces draped on the ground, one batch (one draw call) per material: the kerb faces
 * and skirts join the concrete. The UVs are world metres divided by the texture repeat, so
 * the textures line up across tiles. Asphalt keeps the offset across the road per vertex in
 * the attribute "across" for the tyre tracks of its material.
 */
export function createRoads(
  data: Pick<RoadData, "meshes" | "edges">,
  ground: HeightField,
): RoadBatch[] {
  return assembleRoads(data, ground, (mesh) => drapeMesh(mesh, ground));
}

function assembleRoads(
  data: Pick<RoadData, "meshes" | "edges">,
  ground: HeightField,
  drape: (mesh: RoadMesh) => Draped,
): RoadBatch[] {
  const joined = new Map<RoadMaterial, Joined>();
  const part = (material: RoadMaterial) => {
    let found = joined.get(material);
    if (!found) {
      found = new Joined();
      joined.set(material, found);
    }
    return found;
  };
  for (const mesh of data.meshes) {
    const draped = drape(mesh);
    if (!draped.indices.length) continue;
    const { repeat, repeatZ = repeat } = ROAD_MATERIALS[mesh.material];
    const p = draped.positions;
    part(mesh.material).add(draped, (v) => [
      (p[3 * v] as number) / repeat,
      -(p[3 * v + 2] as number) / repeatZ,
    ]);
  }
  const faces = drapeEdges(data.edges, ground);
  if (faces.indices.length) {
    const { repeat } = ROAD_MATERIALS.concrete;
    const p = faces.positions;
    part("concrete").add(faces, (v) => [
      (faces.along[v] as number) / repeat,
      (p[3 * v + 1] as number) / repeat,
    ]);
  }
  return [...joined]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([material, pieces]) => pieces.batch(material));
}

function edgeBounds(run: EdgeRun): [number, number, number, number] {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let k = 0; k < run.points.length; k += 2) {
    const x = run.points[k] as number;
    const z = run.points[k + 1] ?? 0;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, z);
    bottom = Math.max(bottom, z);
  }
  return [left, top, right, bottom];
}

/** Side of each camera cell in metres. */
export const ROAD_VIEW_CELL = 10;

/** Use detailed geometry near the viewer and the world orthophoto in the distance. */
export function createRoadView(data: RoadData, ground: HeightField) {
  const { tileSize } = data;
  const surfaces = data.meshes.map((mesh) => ({
    mesh,
    bounds: [mesh.x, mesh.z, mesh.x + tileSize, mesh.z + tileSize] as const,
  }));
  const edges = data.edges.map((run) => ({ run, bounds: edgeBounds(run) }));
  const cache = new Map<RoadMesh, Draped>();
  const drape = (mesh: RoadMesh) => {
    let result = cache.get(mesh);
    if (!result) {
      result = drapeMesh(mesh, ground);
      cache.set(mesh, result);
    }
    return result;
  };
  let previousKeys = "";
  let previousX = Infinity;
  let previousZ = Infinity;
  return {
    /** The batches around a place, or null while the last ones still cover it. */
    update(x: number, z: number): RoadBatch[] | null {
      // Reconsider membership only after moving to another 10 m cell. The expanded
      // selection covers every point still visible anywhere in that cell.
      const cellX = Math.floor(x / ROAD_VIEW_CELL) * ROAD_VIEW_CELL;
      const cellZ = Math.floor(z / ROAD_VIEW_CELL) * ROAD_VIEW_CELL;
      if (cellX === previousX && cellZ === previousZ) return null;
      previousX = cellX;
      previousZ = cellZ;
      const includes = ([left, top, right, bottom]: readonly [number, number, number, number]) => {
        const dx = Math.max(left - (cellX + ROAD_VIEW_CELL), cellX - right, 0);
        const dz = Math.max(top - (cellZ + ROAD_VIEW_CELL), cellZ - bottom, 0);
        return dx * dx + dz * dz <= ROAD_FADE.end ** 2;
      };
      const meshes: RoadMesh[] = [];
      const runs: EdgeRun[] = [];
      const keys: number[] = [];
      surfaces.forEach(({ mesh, bounds }, index) => {
        if (includes(bounds)) {
          meshes.push(mesh);
          keys.push(index);
        }
      });
      edges.forEach(({ run, bounds }, index) => {
        if (includes(bounds)) {
          runs.push(run);
          keys.push(surfaces.length + index);
        }
      });
      const nextKeys = keys.join(",");
      if (nextKeys === previousKeys) return null;
      previousKeys = nextKeys;
      return assembleRoads({ meshes, edges: runs }, ground, drape);
    },
  };
}
