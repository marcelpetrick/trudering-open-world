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

  it("has a pointer above the head, with its tip down", () => {
    const { mesh } = createTargetMarker(() => 0);
    const positions = mesh.geometry.getAttribute("position");
    const corners = Array.from({ length: positions.count }, (_, index) => ({
      y: positions.getY(index),
      out: Math.hypot(positions.getX(index), positions.getZ(index)),
    }));
    // The pointer is wider than the beam, which is 0.45 m, at its top only.
    const wide = corners.filter(({ out }) => out > 0.5);
    expect(Math.max(...wide.map(({ out }) => out))).toBeCloseTo(0.9, 6);
    for (const { y } of wide) expect(y).toBeCloseTo(4.2, 6);
    const tips = corners.filter(({ y, out }) => out < 1e-6 && y > 0 && y < 4);
    expect(tips.length).toBeGreaterThan(0);
    for (const { y } of tips) expect(y).toBeCloseTo(2.6, 6);
    expect(Math.max(...corners.map(({ y }) => y))).toBeCloseTo(40, 6);
  });

  it("goes with the errand", () => {
    const { mesh, show } = createTargetMarker(() => 0);
    show({ x: 1, z: 1 });
    show(undefined);
    expect(mesh.visible).toBe(false);
  });
});
