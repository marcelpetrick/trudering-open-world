// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: takes a group of the scene away for good. three.js keeps the geometries, the shaders and
 * the textures of a removed object on the graphics card until someone frees them. Only for a group
 * that owns all of them: what another object still uses would have to load again.
 */
import { InstancedMesh, type Material, Mesh, type Object3D, Points, Texture } from "three";

function freeMaterial(material: Material) {
  const uniforms = "uniforms" in material ? (material.uniforms as object) : {};
  const values = Object.values(uniforms).map(({ value }: { value: unknown }) => value);
  const own = Object.values(material) as unknown[];
  for (const one of [...own, ...values]) if (one instanceof Texture) one.dispose();
  material.dispose();
}

export function takeAway(group: Object3D) {
  group.removeFromParent();
  group.traverse((one) => {
    if (one instanceof InstancedMesh) one.dispose();
    if (!(one instanceof Mesh || one instanceof Points)) return;
    const { geometry, material, customDepthMaterial } = one as Mesh;
    geometry.dispose();
    for (const each of [material, customDepthMaterial ?? []].flat()) freeMaterial(each);
  });
}
