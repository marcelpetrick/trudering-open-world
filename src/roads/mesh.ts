// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  type Material,
  type Object3D,
} from "three";
import type { HeightField } from "../game/terrainHeight";
import { drapeEdges, drapeMesh, type Draped } from "./drape";
import type { EdgeRun, RoadData, RoadMaterial, RoadMesh } from "./format";
import { ROAD_FADE, ROAD_MATERIALS } from "./materials";

/** Draped pieces of one material with their texture coordinates, joined into one geometry. */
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

  geometry() {
    const result = new BufferGeometry();
    result.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    result.setAttribute("uv", new Float32BufferAttribute(this.uvs, 2));
    if (this.hasAcross) result.setAttribute("across", new Float32BufferAttribute(this.across, 2));
    result.setIndex(this.indices);
    result.computeVertexNormals();
    result.computeBoundingSphere();
    return result;
  }
}

/**
 * Road surfaces draped on the ground, one mesh (one draw call) per material: the kerb faces
 * and skirts join the concrete. The UVs are world metres divided by the texture repeat, so
 * the textures line up across tiles. Asphalt keeps the offset across the road per vertex in
 * the attribute "across" for the tyre tracks of its material.
 */
export function createRoads(
  data: Pick<RoadData, "meshes" | "edges">,
  ground: HeightField,
  materials: Record<RoadMaterial, Material>,
): Group {
  return assembleRoads(data, ground, materials, (mesh) => drapeMesh(mesh, ground));
}

function assembleRoads(
  data: Pick<RoadData, "meshes" | "edges">,
  ground: HeightField,
  materials: Record<RoadMaterial, Material>,
  drape: (mesh: RoadMesh) => Draped,
) {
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
      (p[3 * v] ?? 0) / repeat,
      -(p[3 * v + 2] ?? 0) / repeatZ,
    ]);
  }
  const faces = drapeEdges(data.edges, ground);
  if (faces.indices.length) {
    const { repeat } = ROAD_MATERIALS.concrete;
    const p = faces.positions;
    const along = faces.along ?? new Float32Array();
    part("concrete").add(faces, (v) => [(along[v] ?? 0) / repeat, (p[3 * v + 1] ?? 0) / repeat]);
  }
  const group = new Group();
  group.name = "roads";
  for (const [material, pieces] of [...joined].sort(([a], [b]) => a.localeCompare(b))) {
    const object = new Mesh(pieces.geometry(), materials[material]);
    object.name = `roads ${material}`;
    object.receiveShadow = true;
    group.add(object);
  }
  return group;
}

function edgeBounds(run: EdgeRun): [number, number, number, number] {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let k = 0; k < run.points.length; k += 2) {
    const x = run.points[k] ?? 0;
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
export function createRoadView(
  data: RoadData,
  ground: HeightField,
  materials: Record<RoadMaterial, Material>,
) {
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
  const group = new Group();
  group.name = "roads";
  let previousKeys = "";
  let previousX = Infinity;
  let previousZ = Infinity;
  return {
    group,
    update(x: number, z: number) {
      // Reconsider membership only after moving to another 10 m cell. The expanded
      // selection covers every point still visible anywhere in that cell.
      const cellX = Math.floor(x / ROAD_VIEW_CELL) * ROAD_VIEW_CELL;
      const cellZ = Math.floor(z / ROAD_VIEW_CELL) * ROAD_VIEW_CELL;
      if (cellX === previousX && cellZ === previousZ) return false;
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
      if (nextKeys === previousKeys) return false;
      previousKeys = nextKeys;
      const next = assembleRoads({ meshes, edges: runs }, ground, materials, drape);
      for (const child of group.children)
        (child as Object3D & Pick<Mesh, "geometry">).geometry.dispose();
      group.clear();
      for (const child of next.children.slice()) group.add(child);
      return true;
    },
  };
}
