// SPDX-License-Identifier: GPL-3.0-or-later
import { readDeltas } from "../deltas";

/** Surfaces of the sports ground (REQ-069): artificial turf, lawn, running track, court, sand. */
export type SportsMaterial = "turf" | "lawn" | "track" | "court" | "sand";

/**
 * Surfaces of the road file (REQ-017) and of the sports ground, in the order of the pipeline. The
 * gutter is not in a file: the client lays it along the kerbs (kerbside in mesh.ts, REQ-079).
 */
export type RoadMaterial =
  "asphalt" | "paving" | "concrete" | "paint" | "grass" | SportsMaterial | "gutter";

/** Triangles of one material in one tile, before they are draped on the terrain. */
export interface RoadMesh {
  /** Tile corner in metres. */
  x: number;
  z: number;
  material: RoadMaterial;
  /** World x and z of each vertex, in metres. */
  positions: Float32Array;
  /** Height of each vertex above the terrain triangles, in metres. */
  lifts: Float32Array;
  indices: Uint32Array;
  /**
   * Per vertex of asphalt: the offset from the nearest car way centreline (positive on its
   * right) and that way's half width, in metres. Walking asphalt has 0 and 0. On turf and lawn:
   * the metres along the pitch from its middle, and 0.
   */
  across?: Float32Array;
}

/**
 * One polyline along the edge of a raised surface. The raised surface lies on the side
 * (dz, -dx) of each segment direction (dx, dz); the faces point to (-dz, dx).
 */
export interface EdgeRun {
  /** World x and z of each point, in metres. */
  points: Float32Array;
  /** Height of the top of the face above the terrain, in metres. */
  tops: Float32Array;
  /** Height of the bottom of the face above the terrain: the road, or below the ground. */
  bottom: number;
}

export interface RoadData {
  tileSize: number;
  meshes: RoadMesh[];
  edges: EdgeRun[];
  stats: Record<string, unknown>;
}

interface MeshEntry {
  x: number;
  z: number;
  material: RoadMaterial;
  vertices: number;
  triangles: number;
  indexBytes: 2 | 4;
  across: boolean;
  offset: number;
}

interface EdgeEntry {
  x: number;
  z: number;
  runs: number;
  points: number;
  offset: number;
}

interface Header {
  format: number;
  tileSize: number;
  positionUnit: number;
  liftUnit: number;
  edgeBottoms: [number, number];
  meshes: MeshEntry[];
  edges: EdgeEntry[];
  stats: Record<string, unknown>;
}

/** The format that the pipeline writes (pipeline/roads.py): every buffer holds differences. */
const FORMAT = 3;
const VERTEX_BYTES = 6;
/** A 16-bit number with its sign. */
const signed = (value: number) => (value << 16) >> 16;
const padded = (bytes: number) => Math.ceil(bytes / 4) * 4;

function readVertices(
  bytes: Uint8Array,
  offset: number,
  count: number,
  x: number,
  z: number,
  header: Header,
) {
  const positions = new Float32Array(2 * count);
  const lifts = new Float32Array(count);
  const table = readDeltas(bytes, offset, count, 3);
  for (let v = 0; v < count; v++) {
    positions[2 * v] = x + (table[3 * v] as number) * header.positionUnit;
    positions[2 * v + 1] = z + (table[3 * v + 1] as number) * header.positionUnit;
    lifts[v] = signed(table[3 * v + 2] as number) * header.liftUnit;
  }
  return { positions, lifts };
}

/** The corners of the triangles: 16 bits each, or a table of their low and high halves. */
function readIndices(bytes: Uint8Array, offset: number, count: number, size: 2 | 4) {
  const halves = readDeltas(bytes, offset, count, size / 2);
  if (size === 2) return new Uint32Array(halves);
  return Uint32Array.from(
    { length: count },
    (_, i) => (halves[2 * i] as number) + (halves[2 * i + 1] as number) * 0x10000,
  );
}

/** Reads roads.bin: "RDS1", the JSON header length, the JSON header and the buffers. */
export function parseRoads(buffer: ArrayBuffer): RoadData {
  const file = new Uint8Array(buffer);
  if (new TextDecoder().decode(file.subarray(0, 4)) !== "RDS1") {
    throw new Error("Not a roads file (RDS1).");
  }
  const length = new DataView(buffer).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(file.subarray(8, 8 + length))) as Header;
  if (header.format !== FORMAT) {
    throw new Error(
      `The roads file has format ${header.format}, but this game reads format ${FORMAT}.`,
    );
  }
  const bytes = file.subarray(8 + length);
  const meshes = header.meshes.map((entry): RoadMesh => {
    const { positions, lifts } = readVertices(
      bytes,
      entry.offset,
      entry.vertices,
      entry.x,
      entry.z,
      header,
    );
    const start = entry.offset + padded(entry.vertices * VERTEX_BYTES);
    const indices = readIndices(bytes, start, entry.triangles * 3, entry.indexBytes);
    const mesh: RoadMesh = {
      x: entry.x,
      z: entry.z,
      material: entry.material,
      positions,
      lifts,
      indices,
    };
    if (entry.across) {
      const from = start + padded(indices.length * entry.indexBytes);
      mesh.across = Float32Array.from(
        readDeltas(bytes, from, entry.vertices, 2),
        (value) => signed(value) * header.positionUnit,
      );
    }
    return mesh;
  });
  const edges: EdgeRun[] = [];
  for (const entry of header.edges) {
    const runs = readDeltas(bytes, entry.offset, entry.runs, 2);
    const all = readVertices(
      bytes,
      entry.offset + 4 * entry.runs,
      entry.points,
      entry.x,
      entry.z,
      header,
    );
    let first = 0;
    for (let run = 0; run < entry.runs; run++) {
      const count = runs[2 * run] as number;
      const kind = runs[2 * run + 1] as number;
      edges.push({
        points: all.positions.slice(2 * first, 2 * (first + count)),
        tops: all.lifts.slice(first, first + count),
        bottom: kind === 0 ? header.edgeBottoms[0] : header.edgeBottoms[1],
      });
      first += count;
    }
  }
  return { tileSize: header.tileSize, meshes, edges, stats: header.stats };
}
