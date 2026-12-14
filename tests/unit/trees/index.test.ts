// SPDX-License-Identifier: GPL-3.0-or-later
import { Color, Matrix4, ShaderLib } from "three";
import type { Material } from "three";
import { describe, expect, it } from "vitest";
import { createTreeMeshes, update } from "../../../src/trees";
import { createTreeInstances } from "../../../src/trees/instances";
import type { TreeRecord } from "../../../src/trees/instances";

const records = [
  { x: 7, z: 5, height: 14, kind: 1 },
  { x: -7, z: 5, height: 14, kind: 0 },
  { x: -5, z: 4, height: 28, kind: 0 },
  { x: 10, z: -2, height: 9, kind: 1 },
] as const satisfies readonly TreeRecord[];

describe("tree meshes", () => {
  it("creates no empty batches and uploads transforms, colours and shadow flags", () => {
    const heightAt = () => 2;
    expect(createTreeMeshes([], heightAt)).toEqual([]);
    const meshes = createTreeMeshes(records, heightAt);
    expect(meshes.map(({ count }) => count)).toEqual([1, 2, 1]);
    expect(meshes.map(({ name }) => name)).toEqual(["spruce", "broadleaf", "pine"]);
    const instances = createTreeInstances(records, heightAt);
    for (const mesh of meshes) {
      expect(mesh.castShadow).toBe(true);
      expect(mesh.receiveShadow).toBe(true);
      expect(mesh.boundingSphere?.radius).toBeGreaterThan(0);
      expect(mesh.instanceMatrix.version).toBe(1);
      expect(mesh.instanceColor?.version).toBe(1);
      const batch = instances.filter(({ archetype }) => archetype === mesh.name);
      batch.forEach(({ matrix, colour }, index) => {
        const transform = new Matrix4();
        const tint = new Color();
        mesh.getMatrixAt(index, transform);
        mesh.getColorAt(index, tint);
        expect(transform.toArray()).toEqual(matrix.toArray().map(Math.fround));
        expect(tint.toArray()).toEqual(colour.toArray().map(Math.fround));
      });
    }
  });

  it("shares live wind time across the foliage and shadow shaders", () => {
    const [mesh] = createTreeMeshes(records.slice(0, 1), () => 0);
    expect(mesh).toBeDefined();
    if (!mesh) throw new Error("Missing broadleaf mesh");
    const { material, customDepthMaterial } = mesh;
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
