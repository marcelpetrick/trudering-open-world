// SPDX-License-Identifier: GPL-3.0-or-later
// The road batches as plain arrays. This runs in the road worker, so nothing here may import
// Three.js: the worker would carry a second copy of the library (docs/perf.md).
import type { HeightField } from "../game/terrainHeight";
import { sortByCell } from "../look/cells";
import type { RoadBatch, RoadTile, RoadViewReply } from "./batches";
import { drapeEdges, drapeMesh, type Draped } from "./drape";
import type { EdgeRun, RoadData, RoadMaterial } from "./format";
import { ROAD_FADE, ROAD_MATERIALS } from "./materials";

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

/** Edge of the squares of a tile that are drawn or left out together, in metres. */
const DRAW_CELL = 32;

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
    const sorted = sortByCell(positions, this.indices, DRAW_CELL);
    const index = long ? sorted.index : new Uint16Array(sorted.index);
    return {
      material,
      index,
      cells: sorted.cells,
      positions,
      normals: vertexNormals(positions, index),
      uv: new Float32Array(this.uvs),
      across: this.hasAcross ? new Float32Array(this.across) : undefined,
    };
  }
}

/**
 * Road surfaces draped on the ground, one batch per material: the kerb faces
 * and skirts join the concrete. The UVs are world metres divided by the texture repeat, so
 * the textures line up across tiles. Asphalt keeps the offset across the road per vertex in
 * the attribute "across" for the tyre tracks of its material.
 */
export function createRoads(
  data: Pick<RoadData, "meshes" | "edges">,
  ground: HeightField,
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
    const draped = drapeMesh(mesh, ground);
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

type Bounds = [left: number, top: number, right: number, bottom: number];

function edgeBounds(run: EdgeRun): Bounds {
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
/** A tile this close, in metres, is made ahead, before it comes into sight at ROAD_FADE.end. */
export const ROAD_PREFETCH = ROAD_FADE.end + 60;
/** A tile stays until it is this far away, so a turn on its edge does not make it again. */
export const ROAD_KEEP = ROAD_PREFETCH + 40;

/** The surfaces and kerbs of one tile, and the space they fill on the map. */
interface Source extends Pick<RoadData, "meshes" | "edges"> {
  bounds: Bounds;
}

/** Sorts the roads by tile. A kerb belongs to the tile of its middle. */
export function roadTiles({ tileSize, meshes, edges }: RoadData): Map<string, Source> {
  const tiles = new Map<string, Source>();
  const tileAt = ([left, top, right, bottom]: Bounds) => {
    const column = Math.floor((left + right) / 2 / tileSize);
    const key = `${column},${Math.floor((top + bottom) / 2 / tileSize)}`;
    let tile = tiles.get(key);
    if (!tile) {
      tile = { meshes: [], edges: [], bounds: [left, top, right, bottom] };
      tiles.set(key, tile);
    }
    const [west, north, east, south] = tile.bounds;
    tile.bounds = [
      Math.min(west, left),
      Math.min(north, top),
      Math.max(east, right),
      Math.max(south, bottom),
    ];
    return tile;
  };
  for (const mesh of meshes) {
    tileAt([mesh.x, mesh.z, mesh.x + tileSize, mesh.z + tileSize]).meshes.push(mesh);
  }
  for (const run of edges) tileAt(edgeBounds(run)).edges.push(run);
  return tiles;
}

/** Use detailed geometry near the viewer and the world orthophoto in the distance. */
export function createRoadView(data: RoadData, ground: HeightField) {
  const tiles = roadTiles(data);
  const sent = new Set<string>();
  let previousX = Infinity;
  let previousZ = Infinity;
  return {
    /** The tiles that come and go around a place, or null while the last ones still cover it. */
    update(x: number, z: number): RoadViewReply {
      // Reconsider membership only after moving to another 10 m cell. The expanded
      // selection covers every point still visible anywhere in that cell.
      const cellX = Math.floor(x / ROAD_VIEW_CELL) * ROAD_VIEW_CELL;
      const cellZ = Math.floor(z / ROAD_VIEW_CELL) * ROAD_VIEW_CELL;
      if (cellX === previousX && cellZ === previousZ) return null;
      previousX = cellX;
      previousZ = cellZ;
      const away = ([left, top, right, bottom]: Bounds) =>
        Math.hypot(
          Math.max(left - (cellX + ROAD_VIEW_CELL), cellX - right, 0),
          Math.max(top - (cellZ + ROAD_VIEW_CELL), cellZ - bottom, 0),
        );
      const places = [...tiles].map(([key, tile]) => ({ key, tile, away: away(tile.bounds) }));
      const drop = places.filter((place) => sent.has(place.key) && place.away > ROAD_KEEP);
      const missing = places.filter((place) => !sent.has(place.key));
      const inSight = missing.filter((place) => place.away <= ROAD_FADE.end);
      // One tile ahead per step: its upload must not wait for others in the same picture.
      const ahead = missing
        .filter((place) => place.away <= ROAD_PREFETCH)
        .sort((a, b) => a.away - b.away)
        .slice(0, 1);
      const next = inSight.length ? inSight : ahead;
      if (!next.length && !drop.length) return null;
      for (const { key } of drop) sent.delete(key);
      const add = next.map(({ key, tile }): RoadTile => {
        sent.add(key);
        return { key, batches: createRoads(tile, ground) };
      });
      return { add, drop: drop.map(({ key }) => key) };
    },
  };
}
