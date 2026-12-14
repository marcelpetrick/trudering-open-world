// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Box3,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Sphere,
} from "three";
import type { BufferGeometry } from "three";
import { createTreeGeometry, treeArchetypes } from "./geometry";
import { createTreeInstances } from "./instances";
import type { HeightAt, TreeRecord } from "./instances";
import { maxTreeSway, swayTreeVertices } from "./wind";

export type { TreeRecord } from "./instances";
export { update } from "./wind";

export function createTreeMeshes(
  records: readonly TreeRecord[],
  heightAt: HeightAt,
): InstancedMesh<BufferGeometry, MeshStandardMaterial>[] {
  const instances = createTreeInstances(records, heightAt);
  const material = new MeshStandardMaterial({ vertexColors: true, flatShading: true });
  const depthMaterial = new MeshDepthMaterial();
  material.onBeforeCompile = swayTreeVertices;
  depthMaterial.onBeforeCompile = swayTreeVertices;

  return treeArchetypes.flatMap((archetype) => {
    const batch = instances.filter((instance) => instance.archetype === archetype);
    if (batch.length === 0) return [];

    const geometry = createTreeGeometry(archetype);
    const bounds = new Box3().setFromArray(geometry.getAttribute("position").array);
    const sphere = bounds.getBoundingSphere(new Sphere());
    sphere.radius += maxTreeSway;
    geometry.boundingSphere = sphere;

    const mesh = new InstancedMesh(geometry, material, batch.length);
    mesh.name = archetype;
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(batch.length * 3), 3);
    batch.forEach(({ matrix, colour }, index) => {
      mesh.setMatrixAt(index, matrix);
      mesh.setColorAt(index, colour);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = depthMaterial;
    mesh.computeBoundingSphere();
    return [mesh];
  });
}
