// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Box3,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Sphere,
} from "three";
import type { BufferGeometry, Vector3 } from "three";
import { STATIC_SHADOW_LAYER } from "../shadows";
import { createTreeGeometry, treeArchetypes } from "./geometry";
import { createTreeInstances } from "./instances";
import type { HeightAt, TreeRecord } from "./instances";
import { maxTreeSway, swayTreeVertices } from "./wind";

export type { TreeRecord } from "./instances";
export { update } from "./wind";

/**
 * Edge of a tree batch in metres. Each batch is one draw call per tree type. At the start
 * view, 200 m cells give 119 draw calls in total without the shadow passes, and 120 m
 * cells give 174 (limit 150).
 */
const CELL_SIZE = 200;
const NEAR_DISTANCE = 120;
const MIDDLE_DISTANCE = 400;
const levels = ["near", "middle", "far"] as const;

export function createTreeMeshes(records: readonly TreeRecord[], heightAt: HeightAt) {
  const cells = new Map<string, ReturnType<typeof createTreeInstances>>();
  for (const instance of createTreeInstances(records, heightAt)) {
    const { elements } = instance.matrix;
    const x = Math.floor(elements[12] / CELL_SIZE);
    const z = Math.floor(elements[14] / CELL_SIZE);
    const key = `${x},${z}`;
    const cell = cells.get(key) ?? [];
    cell.push(instance);
    cells.set(key, cell);
  }

  const material = new MeshStandardMaterial({ vertexColors: true, flatShading: true });
  const depthMaterial = new MeshDepthMaterial();
  material.onBeforeCompile = swayTreeVertices;
  depthMaterial.onBeforeCompile = swayTreeVertices;

  const batches = treeArchetypes.flatMap((archetype) => {
    const geometries = levels.map((level) => createTreeGeometry(archetype, level));
    const [near, middle, far] = geometries as [BufferGeometry, BufferGeometry, BufferGeometry];
    const bounds = new Box3();
    for (const geometry of geometries) {
      bounds.union(new Box3().setFromArray(geometry.getAttribute("position").array));
    }
    const sphere = bounds.getBoundingSphere(new Sphere());
    sphere.radius += maxTreeSway;
    near.boundingSphere = sphere;

    return [...cells.values()].flatMap((cell) => {
      const instances = cell.filter((instance) => instance.archetype === archetype);
      if (instances.length === 0) return [];

      const mesh = new InstancedMesh(near, material, instances.length);
      mesh.name = archetype;
      const colours = new InstancedBufferAttribute(new Float32Array(instances.length * 3), 3);
      mesh.instanceColor = colours;
      instances.forEach(({ matrix, colour }, index) => {
        mesh.setMatrixAt(index, matrix);
        mesh.setColorAt(index, colour);
      });
      mesh.instanceMatrix.needsUpdate = true;
      colours.needsUpdate = true;
      mesh.receiveShadow = true;
      // The fixed sphere encloses all three meshes and the wind displacement.
      // Three.js uses it to cull this batch for both scene and shadow cameras.
      mesh.computeBoundingSphere();
      // The static shadow map draws a far-level stand-in instead of the visible batch, so a
      // redraw of that map stays cheap (tech.md B18 item 5). It shares the instance transforms.
      const shadow = new InstancedMesh(far, material, instances.length);
      shadow.instanceMatrix = mesh.instanceMatrix;
      shadow.boundingSphere = mesh.boundingSphere;
      shadow.layers.set(STATIC_SHADOW_LAYER);
      shadow.castShadow = true;
      shadow.customDepthMaterial = depthMaterial;
      mesh.add(shadow);
      const { center: centre, radius } = mesh.boundingSphere as Sphere;
      return [{ mesh, centre, radius, near, middle, far }];
    });
  });
  return {
    meshes: batches.map(({ mesh }) => mesh),
    updateLod(camera: Vector3) {
      for (const { mesh, centre, radius, near, middle, far } of batches) {
        // Distance to the nearest point of the batch, so no tree near the camera is simplified.
        const distance = camera.distanceTo(centre) - radius;
        mesh.geometry = distance < NEAR_DISTANCE ? near : distance < MIDDLE_DISTANCE ? middle : far;
      }
    },
  };
}
