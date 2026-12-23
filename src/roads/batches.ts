// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  Sphere,
  Vector3,
  type Group,
  type Material,
  type Object3D,
} from "three";
import type { HeightField } from "../game/terrainHeight";
import type { RoadMaterial } from "./format";

export interface RoadBatch {
  material: RoadMaterial;
  index: Uint16Array | Uint32Array;
  positions: Float32Array;
  normals: Float32Array;
  uv: Float32Array;
  across: Float32Array | undefined;
  sphere: [number, number, number, number];
}

export type RoadViewRequest = { bytes: ArrayBuffer; field: HeightField } | { x: number; z: number };
export type RoadViewReply = RoadBatch[] | null;

/** Wraps transferred arrays in Three.js objects and drops the previous GPU buffers. */
export function mountRoadBatches(
  group: Group,
  batches: readonly RoadBatch[],
  materials: Record<RoadMaterial, Material>,
) {
  for (const child of group.children)
    (child as Object3D & Pick<Mesh, "geometry">).geometry.dispose();
  group.clear();
  for (const { material, index, positions, normals, uv, across, sphere } of batches) {
    const geometry = new BufferGeometry();
    geometry.setIndex(new BufferAttribute(index, 1));
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new BufferAttribute(normals, 3));
    geometry.setAttribute("uv", new BufferAttribute(uv, 2));
    if (across) geometry.setAttribute("across", new BufferAttribute(across, 2));
    geometry.boundingSphere = new Sphere(new Vector3(sphere[0], sphere[1], sphere[2]), sphere[3]);
    const mesh = new Mesh(geometry, materials[material]);
    mesh.name = `roads ${material}`;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}
