// SPDX-License-Identifier: GPL-3.0-or-later
import { Matrix4, Mesh, type Group, type Material } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { prepareFacadeGeometry } from "./facadeGeometry";
import { materialRole, type MaterialRole } from "./format2";

export interface BuildingMaterials {
  walls: Material;
  roofs: Material;
  plinths: Material;
}

/**
 * Joins the parts of one material into its first part, in the space of `scene`. The pipeline
 * splits each material at 65,535 vertices, and every part spans the whole slice, so the
 * camera cannot cull them anyway; one mesh per material saves the extra draw calls.
 */
function mergeParts(scene: Group, parts: Mesh[]): Mesh[] {
  const [first] = parts as [Mesh, ...Mesh[]];
  if (parts.length === 1) return parts;
  const toScene = new Matrix4().copy(scene.matrixWorld).invert();
  const geometries = parts.map((part) =>
    part.geometry.clone().applyMatrix4(new Matrix4().multiplyMatrices(toScene, part.matrixWorld)),
  );
  const merged = mergeGeometries(geometries);
  for (const geometry of geometries) geometry.dispose();
  // Parts with different attributes cannot share one buffer; they stay apart.
  if (!merged) return parts;
  for (const part of parts) {
    part.geometry.dispose();
    part.removeFromParent();
  }
  first.geometry = merged;
  first.position.set(0, 0, 0);
  first.quaternion.identity();
  first.scale.set(1, 1, 1);
  scene.add(first);
  first.updateMatrixWorld(true);
  return [first];
}

/**
 * Prepares the format 2 building meshes: walls get their facade layout while still indexed,
 * then every part is flattened to triangles with face normals, and the parts of each
 * material are merged. The material follows the glTF material name ("Walls", "Roofs",
 * "Plinths"); other parts keep theirs. Shadows are cast by the shadow cells (D-012), so the
 * meshes only receive them.
 */
export function prepareLookBuildings(scene: Group, materials: BuildingMaterials): Mesh[] {
  scene.updateMatrixWorld(true);
  const byRole = new Map<MaterialRole, Mesh[]>();
  scene.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const role = materialRole((part.material as Material).name);
    if (role === "walls") prepareFacadeGeometry(part);
    const indexed = part.geometry;
    part.geometry = indexed.toNonIndexed();
    indexed.dispose();
    part.geometry.computeVertexNormals();
    if (role !== "unknown") part.material = materials[role];
    part.receiveShadow = true;
    byRole.set(role, [...(byRole.get(role) ?? []), part]);
  });
  return [...byRole].flatMap(([role, parts]) =>
    role === "unknown" ? parts : mergeParts(scene, parts),
  );
}
