// SPDX-License-Identifier: GPL-3.0-or-later
// The road batches as plain arrays. This runs in the road worker, so nothing here may import
// Three.js: the worker would carry a second copy of the library (docs/perf.md).
import type { HeightField } from "../game/terrainHeight";
import { sortByCell } from "../look/cells";
import type { Place } from "../look/eyes";
import type { RoadBatch, RoadTile, RoadViewReply } from "./batches";
import { drapeEdges, drapeMesh, terrainTriangleHeight, type Draped } from "./drape";
import type { EdgeRun, RoadData, RoadMaterial } from "./format";
import { GULLY_COVER, GULLY_SPACING, ROAD_FADE, ROAD_MATERIALS } from "./materials";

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

/** Width of the dirty strip beside a kerb, in metres. */
export const GUTTER_WIDTH = 0.6;
/**
 * The strip lies this high above the terrain, in metres: 2 cm above the asphalt. With a step of 2 m
 * it stays above it in 99 of 100 places, and it needs a fifth of the triangles of an exact one.
 */
const GUTTER_LIFT = 0.05;
const GUTTER_STEP = 2;
/** One straight piece of kerb in this many metres has a repair in the lane beside it. */
const REPAIR_SPACING = 45;
/** The shortest straight piece of kerb with room for a repair, in metres. */
const REPAIR_ROOM = 4;
/** A kerb that stands out less than this is lowered, for a driveway or a crossing, in metres. */
const LOWERED = 0.05;
/** A quad this close to the middle of a drain cover shows a part of it or of its soft edge, in metres. */
const COVER_REACH = 2 * GULLY_COVER.halfAlong;

/** A stable number from 0 to 1 for a place in the world and a use. */
function chance(x: number, z: number, use: number): number {
  const seed =
    Math.imul(Math.round(10 * x), 73_856_093) ^ Math.imul(Math.round(10 * z), 19_349_663);
  const mixed = Math.imul(seed ^ (seed >>> 15) ^ Math.imul(use, 0x9e3779b9), 0x85ebca6b);
  return ((mixed ^ (mixed >>> 13)) >>> 0) / 2 ** 32;
}

interface StraightPart {
  x: number;
  z: number;
  dx: number;
  dz: number;
  length: number;
  /** The metres along the kerb where it starts, and the height of the kerb at both ends. */
  start: number;
  tops: readonly [number, number];
}

/** The straight parts of a kerb, each with its start, its direction and its length. */
function straightParts({ points, tops }: EdgeRun): StraightPart[] {
  const parts: StraightPart[] = [];
  let start = 0;
  for (let k = 0; k + 3 < points.length; k += 2) {
    const [x = 0, z = 0, nextX = 0, nextZ = 0] = points.subarray(k, k + 4);
    const [top = 0, nextTop = 0] = tops.subarray(k / 2, k / 2 + 2);
    const length = Math.hypot(nextX - x, nextZ - z);
    if (!length) continue;
    const [dx, dz] = [(nextX - x) / length, (nextZ - z) / length];
    parts.push({ x, z, dx, dz, length, start, tops: [top, nextTop] });
    start += length;
  }
  return parts;
}

/** Whether the kerb is lowered at a drain cover with its middle at `middle` metres along. */
function loweredAt(parts: readonly StraightPart[], bottom: number, middle: number): boolean {
  return parts.some(({ start, length, tops: [top, nextTop] }) => {
    const from = Math.max(middle - GULLY_COVER.halfAlong - start, 0);
    const to = Math.min(middle + GULLY_COVER.halfAlong - start, length);
    const topAt = (metres: number) => top + ((nextTop - top) * metres) / length;
    return from <= to && Math.min(topAt(from), topAt(to)) < bottom + LOWERED;
  });
}

/**
 * REQ-079: the strip beside each kerb of a street, with the dirt, leaves and drain covers, and
 * repairs in the lane that lie square to the kerb. The shader reads "across" (gutter in
 * materials.ts):
 * - in the strip the metres along the kerb, moved so that each drain cover has its middle at 14 m,
 *   42 m and so on, and the metres away from the kerb (below 50). Where the kerb is lowered, the
 *   metres along jump by 14 m, so no cover shows there: a street has its drains beside a full kerb;
 * - in a repair the metres from its middle, along and away, each plus 1000 times half its size.
 */
export function kerbside(
  edges: readonly EdgeRun[],
  ground: HeightField,
): Required<Omit<Draped, "along">> {
  const positions: number[] = [];
  const across: number[] = [];
  const indices: number[] = [];
  const corner = (x: number, z: number, along: number, away: number) => {
    positions.push(x, terrainTriangleHeight(ground, x, z) + GUTTER_LIFT, z);
    across.push(along, away);
  };
  /** Joins the last four corners: near the kerb, away from it, and both again farther along. */
  const join = () => {
    const first = positions.length / 3 - 4;
    indices.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
  };
  type Rung = readonly [x: number, z: number, outX: number, outZ: number];
  const rung = ([x, z, outX, outZ]: Rung, along: number) => {
    corner(x, z, along, 0);
    corner(x + outX * GUTTER_WIDTH, z + outZ * GUTTER_WIDTH, along, GUTTER_WIDTH);
  };
  for (const edge of edges) {
    const { bottom } = edge;
    if (bottom < 0) continue;
    const parts = straightParts(edge);
    const total = parts.reduce((sum, { length }) => sum + length, 0);
    const first = (Math.floor(total / GULLY_SPACING + 0.5) * GULLY_SPACING - total) / 2;
    /** How far the metres along jump in a step, to leave out the cover at a lowered kerb. */
    const jumpAt = (from: number, to: number) => {
      const middle = (Math.floor((from + to) / 2 / GULLY_SPACING) + 0.5) * GULLY_SPACING;
      const shows = from < middle + COVER_REACH && to > middle - COVER_REACH;
      return shows && loweredAt(parts, bottom, middle - first) ? GULLY_SPACING / 2 : 0;
    };
    let along = first;
    let jump = NaN;
    let last: Rung | undefined;
    for (const [k, { x, z, dx, dz, length }] of parts.entries()) {
      // The street lies on the side (-dz, dx). In a bend the strip keeps its width.
      const next = parts[k + 1] ?? { dx, dz };
      const turn = dx * next.dx + dz * next.dz;
      const [endX, endZ] =
        turn < -0.5 ? [-dz, dx] : [-(dz + next.dz) / (1 + turn), (dx + next.dx) / (1 + turn)];
      last ??= [x, z, -dz, dx];
      const steps = Math.ceil(length / GUTTER_STEP);
      for (let step = 1; step <= steps; step++) {
        const s = (length * step) / steps;
        const to = along + length / steps;
        const jumped = jumpAt(along, to);
        // The strip starts, or it goes on at the same place with other metres along.
        if (jumped !== jump) rung(last, along + jumped);
        jump = jumped;
        along = to;
        const [outX, outZ] = step < steps ? [-dz, dx] : [endX, endZ];
        last = [x + dx * s, z + dz * s, outX, outZ];
        rung(last, along + jump);
        join();
      }
    }
    for (const { x, z, dx, dz, length } of parts) {
      if (length < REPAIR_ROOM || chance(x, z, 0) * REPAIR_SPACING > length) continue;
      // Half its size, in steps of 10 cm, then its middle along the kerb and away from it.
      const sizeA = 6 + Math.floor(12 * chance(x, z, 1));
      const sizeB = 3 + Math.floor(6 * chance(x, z, 2));
      const [halfA, halfB] = [sizeA / 10, sizeB / 10];
      const a = halfA + (length - 2 * halfA) * chance(x, z, 3);
      const b = 0.45 + halfB + 0.25 * chance(x, z, 4);
      const steps = Math.ceil(2 * halfA);
      for (let step = 0; step <= steps; step++) {
        const u = halfA * ((2 * step) / steps - 1);
        for (const v of [-halfB, halfB]) {
          const [s, out] = [a + u, b + v];
          corner(x + dx * s - dz * out, z + dz * s + dx * out, 100 * sizeA + u, 100 * sizeB + v);
        }
        if (step) join();
      }
    }
  }
  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    across: new Float32Array(across),
  };
}

/**
 * Road surfaces draped on the ground, one batch per material: the kerb faces
 * and skirts join the concrete. The UVs are world metres divided by the texture repeat, so
 * the textures line up across tiles. Asphalt keeps the offset across the road per vertex in
 * the attribute "across" for the tyre tracks of its material. With `worn` the gutters come too.
 */
export function createRoads(
  data: Pick<RoadData, "meshes" | "edges">,
  ground: HeightField,
  worn = false,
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
  const strips = kerbside(worn ? data.edges : [], ground);
  // Its shader has no picture, so it needs no texture coordinates.
  if (strips.indices.length) part("gutter").add(strips, () => [0, 0]);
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

/**
 * Use detailed geometry near the viewer and the world orthophoto in the distance. `worn` is for
 * high quality: it adds the gutters.
 */
/** The west and north edges of the squares that the view and the `others` are in, one after the other. */
export const roadCells = (x: number, z: number, others: readonly Place[] = []) =>
  [{ x, z }, ...others]
    .flatMap((place) => [place.x, place.z])
    .map((value) => Math.floor(value / ROAD_VIEW_CELL) * ROAD_VIEW_CELL);

export function createRoadView(data: RoadData, ground: HeightField, worn = false) {
  const tiles = roadTiles(data);
  const sent = new Set<string>();
  let previous = "";
  return {
    /**
     * The tiles that come and go around a place and the `others` (REQ-104), or null while the last ones
     * still cover them.
     */
    update(x: number, z: number, others?: readonly Place[]): RoadViewReply {
      // Reconsider membership only after moving to another 10 m cell. The expanded
      // selection covers every point still visible anywhere in that cell.
      const cells = roadCells(x, z, others);
      if (cells.join(" ") === previous) return null;
      previous = cells.join(" ");
      const away = ([left, top, right, bottom]: Bounds) => {
        const ways = [];
        for (let i = 0; i < cells.length; i += 2) {
          const [cellX, cellZ] = cells.slice(i, i + 2) as [number, number];
          ways.push(
            Math.hypot(
              Math.max(left - (cellX + ROAD_VIEW_CELL), cellX - right, 0),
              Math.max(top - (cellZ + ROAD_VIEW_CELL), cellZ - bottom, 0),
            ),
          );
        }
        return Math.min(...ways);
      };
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
        return { key, batches: createRoads(tile, ground, worn) };
      });
      return { add, drop: drop.map(({ key }) => key) };
    },
  };
}
