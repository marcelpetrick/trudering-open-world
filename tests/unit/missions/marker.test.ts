// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: the mark at the next checkpoint.
import { Box3, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createTargetMarker } from "../../../src/missions/marker";

describe("the marker of the target", () => {
  it("is one hidden mesh that casts no shadow", () => {
    const { mesh } = createTargetMarker(() => 0);
    expect(mesh).toBeInstanceOf(Mesh);
    expect([mesh.visible, mesh.castShadow, mesh.receiveShadow]).toEqual([false, false, false]);
    const material = mesh.material as MeshBasicMaterial;
    expect(material).toBeInstanceOf(MeshBasicMaterial);
    expect([material.transparent, material.depthWrite]).toEqual([true, false]);
  });

  it("stands on the ground at the target and reaches above the houses", () => {
    const { mesh, show } = createTargetMarker((x, z) => x + z);
    show({ x: 10, z: 5 });
    expect(mesh.visible).toBe(true);
    expect(mesh.position.toArray()).toEqual([10, 15, 5]);
    mesh.updateMatrixWorld();
    const box = new Box3().setFromObject(mesh);
    const size = box.getSize(new Vector3());
    expect(box.min.y).toBeCloseTo(15, 5);
    expect(size.y).toBeGreaterThan(20);
    expect(size.x).toBeGreaterThan(1);
    expect(size.x).toBeLessThan(4);
  });

  it("goes with the errand", () => {
    const { mesh, show } = createTargetMarker(() => 0);
    show({ x: 1, z: 1 });
    show(undefined);
    expect(mesh.visible).toBe(false);
  });
});
