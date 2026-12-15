// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Color,
  Frustum,
  InstancedMesh,
  Layers,
  Matrix4,
  PerspectiveCamera,
  ShaderLib,
  Vector3,
} from "three";
import type { Material } from "three";
import { describe, expect, it } from "vitest";
import { STATIC_SHADOW_LAYER } from "../../../src/shadows";
import { createTreeMeshes, update } from "../../../src/trees";
import { createTreeInstances } from "../../../src/trees/instances";
import type { TreeRecord } from "../../../src/trees/instances";

const records = [
  { x: 7, z: 5, height: 14, kind: 1 },
  { x: -7, z: 5, height: 14, kind: 0 },
  { x: -5, z: 4, height: 28, kind: 0 },
  { x: 10, z: -2, height: 9, kind: 1 },
] as const satisfies readonly TreeRecord[];

/** The shadow-only stand-in of a batch: its one child. */
function standIn(mesh: InstancedMesh) {
  const [child, ...rest] = mesh.children;
  if (!(child instanceof InstancedMesh) || rest.length > 0) throw new Error("Missing stand-in");
  return child;
}

describe("tree meshes", () => {
  it("creates no empty batches and uploads transforms, colours and shadow flags", () => {
    const heightAt = () => 2;
    expect(createTreeMeshes([], heightAt).meshes).toEqual([]);
    const { meshes } = createTreeMeshes(records, heightAt);
    expect(meshes.map(({ count }) => count)).toEqual([1, 1, 1, 1]);
    expect(meshes.map(({ name }) => name)).toEqual(["spruce", "broadleaf", "broadleaf", "pine"]);
    const instances = createTreeInstances(records, heightAt);
    for (const mesh of meshes) {
      expect(mesh.castShadow).toBe(false);
      expect(mesh.receiveShadow).toBe(true);
      expect(mesh.boundingSphere?.radius).toBeGreaterThan(0);
      expect(mesh.instanceMatrix.version).toBe(1);
      expect(mesh.instanceColor?.version).toBe(1);
      const i = meshes.indexOf(mesh);
      const instance = instances[[1, 0, 3, 2][i] ?? -1];
      if (!instance) throw new Error("Missing instance");
      const transform = new Matrix4();
      const tint = new Color();
      mesh.getMatrixAt(0, transform);
      mesh.getColorAt(0, tint);
      expect(transform.toArray()).toEqual(instance.matrix.toArray().map(Math.fround));
      expect(tint.toArray()).toEqual(instance.colour.toArray().map(Math.fround));
    }
  });

  it("casts shadows only through low-detail stand-ins on the static shadow layer", () => {
    const { meshes, updateLod } = createTreeMeshes(records, () => 2);
    const shadowLayer = new Layers();
    shadowLayer.set(STATIC_SHADOW_LAYER);
    const camera = new Layers();
    camera.enableAll();
    camera.disable(STATIC_SHADOW_LAYER);
    // Spruce, broadleaf, broadleaf, pine: the triangles of each far level.
    const triangles = [22, 26, 26, 26];
    meshes.forEach((mesh, index) => {
      const shadow = standIn(mesh);
      expect(shadow.castShadow).toBe(true);
      expect(shadow.receiveShadow).toBe(false);
      expect(shadow.layers.mask).toBe(shadowLayer.mask);
      expect(shadow.layers.test(camera)).toBe(false);
      expect(shadow.instanceMatrix).toBe(mesh.instanceMatrix);
      expect(shadow.count).toBe(mesh.count);
      expect(shadow.boundingSphere).toBe(mesh.boundingSphere);
      expect(shadow.customDepthMaterial).toBe(
        standIn(meshes[0] as InstancedMesh).customDepthMaterial,
      );
      expect(shadow.geometry.getAttribute("position").count / 3).toBe(triangles[index]);
    });
    // The stand-in keeps its level when the visible batch changes level.
    updateLod(new Vector3(0, 0, 0));
    expect(standIn(meshes[0] as InstancedMesh).geometry.getAttribute("position").count / 3).toBe(
      22,
    );
  });

  it("culls spatial batches and reduces their geometry as the camera moves away", () => {
    const near = { x: 0, z: 10, height: 12, kind: 1 } as const;
    const far = { ...near, x: 801 };
    const { meshes, updateLod } = createTreeMeshes([near, far], () => 0);
    expect(meshes.map(({ count }) => count)).toEqual([1, 1]);
    const [first, second] = meshes;
    if (!first?.boundingSphere || !second) throw new Error("Missing batches");

    const camera = new PerspectiveCamera(55, 1, 0.2, 1400);
    camera.lookAt(near.x, 0, near.z);
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    expect(frustum.intersectsObject(first)).toBe(true);
    expect(frustum.intersectsObject(second)).toBe(false);

    const { center: centre, radius } = first.boundingSphere;
    const triangles = () => first.geometry.getAttribute("position").count / 3;
    for (const [distance, expected] of [
      [119.9, 352],
      [120.1, 48],
      [399.9, 48],
      [400.1, 26],
      [0, 352],
    ] as const) {
      updateLod(centre.clone().add(new Vector3(radius + distance, 0, 0)));
      expect(triangles()).toBe(expected);
    }
  });

  it("picks the level by the distance to the nearest part of a batch, not its centre", () => {
    // One cell with trees at two opposite corners: the camera is 57 m from the first tree
    // but over 120 m from the batch centre.
    const corner = { x: 1, z: 1, height: 12, kind: 1 } as const;
    const { meshes, updateLod } = createTreeMeshes(
      [corner, { ...corner, x: 119, z: 119 }],
      () => 0,
    );
    expect(meshes.map(({ count }) => count)).toEqual([2]);
    const [batch] = meshes;
    if (!batch?.boundingSphere) throw new Error("Missing batch");
    const camera = new Vector3(-40, 0, -40);
    expect(camera.distanceTo(batch.boundingSphere.center)).toBeGreaterThan(120);
    updateLod(camera);
    expect(batch.geometry.getAttribute("position").count / 3).toBe(352);
  });

  it("shares live wind time across the foliage and shadow shaders", () => {
    const [mesh] = createTreeMeshes(records.slice(0, 1), () => 0).meshes;
    expect(mesh).toBeDefined();
    if (!mesh) throw new Error("Missing broadleaf mesh");
    const { material } = mesh;
    const { customDepthMaterial } = standIn(mesh);
    expect(customDepthMaterial).toBeDefined();
    if (!customDepthMaterial) throw new Error("Missing tree shadow material");
    const surface = { vertexShader: ShaderLib.standard.vertexShader, uniforms: {} };
    const shadow = { vertexShader: ShaderLib.depth.vertexShader, uniforms: {} };
    const compile = (material: Material, shader: typeof surface) => {
      const [parameters, renderer] = [shader, {}] as Parameters<Material["onBeforeCompile"]>;
      material.onBeforeCompile(parameters, renderer);
    };
    update(3);
    compile(material, surface);
    compile(customDepthMaterial, shadow);
    expect(surface.vertexShader).toContain("instanceMatrix[3].xz");
    expect(shadow.vertexShader).toContain("instanceMatrix[3].xz");
    expect(surface.uniforms).toEqual({ treeTime: { value: 3 } });
    expect(shadow.uniforms).toEqual(surface.uniforms);
    update(8.5);
    expect(surface.uniforms).toEqual({ treeTime: { value: 8.5 } });
    expect(shadow.uniforms).toEqual(surface.uniforms);
  });
});
