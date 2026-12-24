// SPDX-License-Identifier: GPL-3.0-or-later
/** Surfaces of the sports ground (REQ-069): artificial turf, lawn, running track, court, sand. */
export type SportsMaterial = "turf" | "lawn" | "track" | "court" | "sand";

/** Surfaces of the road file (REQ-017) and of the sports ground, in the order of the pipeline. */
export type RoadMaterial = "asphalt" | "paving" | "concrete" | "paint" | "grass" | SportsMaterial;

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

const VERTEX_BYTES = 6;
const padded = (bytes: number) => Math.ceil(bytes / 4) * 4;

function readVertices(
  view: DataView,
  offset: number,
  count: number,
  x: number,
  z: number,
  header: Header,
) {
  const positions = new Float32Array(2 * count);
  const lifts = new Float32Array(count);
  for (let v = 0; v < count; v++) {
    const at = offset + v * VERTEX_BYTES;
    positions[2 * v] = x + view.getUint16(at, true) * header.positionUnit;
    positions[2 * v + 1] = z + view.getUint16(at + 2, true) * header.positionUnit;
    lifts[v] = view.getInt16(at + 4, true) * header.liftUnit;
  }
  return { positions, lifts };
}

/** Reads roads.bin: "RDS1", the JSON header length, the JSON header and the buffers. */
export function parseRoads(buffer: ArrayBuffer): RoadData {
  const bytes = new Uint8Array(buffer);
  if (new TextDecoder().decode(bytes.subarray(0, 4)) !== "RDS1") {
    throw new Error("Not a roads file (RDS1).");
  }
  const length = new DataView(buffer).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + length))) as Header;
  if (header.format !== 2) throw new Error(`Unsupported roads format ${header.format}.`);
  const view = new DataView(buffer, 8 + length);
  const meshes = header.meshes.map((entry): RoadMesh => {
    const { positions, lifts } = readVertices(
      view,
      entry.offset,
      entry.vertices,
      entry.x,
      entry.z,
      header,
    );
    const start = entry.offset + padded(entry.vertices * VERTEX_BYTES);
    const indices = new Uint32Array(entry.triangles * 3);
    for (let i = 0; i < indices.length; i++) {
      indices[i] =
        entry.indexBytes === 2
          ? view.getUint16(start + 2 * i, true)
          : view.getUint32(start + 4 * i, true);
    }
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
      mesh.across = new Float32Array(2 * entry.vertices);
      for (let i = 0; i < mesh.across.length; i++) {
        mesh.across[i] = view.getInt16(from + 2 * i, true) * header.positionUnit;
      }
    }
    return mesh;
  });
  const edges: EdgeRun[] = [];
  for (const entry of header.edges) {
    const all = readVertices(
      view,
      entry.offset + 4 * entry.runs,
      entry.points,
      entry.x,
      entry.z,
      header,
    );
    let first = 0;
    for (let run = 0; run < entry.runs; run++) {
      const count = view.getUint16(entry.offset + 4 * run, true);
      const kind = view.getUint16(entry.offset + 4 * run + 2, true);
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
