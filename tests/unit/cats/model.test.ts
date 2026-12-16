// SPDX-License-Identifier: GPL-3.0-or-later
import { Color, Mesh, SkinnedMesh, Vector3 } from "three";
import { expect, it } from "vitest";
import { CAT_RADIUS, createCatModel } from "../../../src/cats/model";

it("builds each cat as one vertex-coloured draw and gives the red cat a 50% wider body", () => {
  const red = createCatModel("red");
  const white = createCatModel("white");

  for (const cat of [red, white]) {
    expect(cat.mesh).toBeInstanceOf(SkinnedMesh);
    expect(cat.mesh.castShadow).toBe(true);
    const renderables: Mesh[] = [];
    cat.mesh.traverseVisible((child) => {
      if (child instanceof Mesh) renderables.push(child);
    });
    expect(renderables).toEqual([cat.mesh]);
    expect(Array.isArray(cat.mesh.material)).toBe(false);
    expect(cat.mesh.material.vertexColors).toBe(true);
    expect(cat.mesh.geometry.groups).toHaveLength(0);
  }

  const bodyWidth = (cat: typeof red) => {
    const geometry = cat.mesh.geometry;
    const pos = geometry.getAttribute("position");
    const color = geometry.getAttribute("color");
    const coat = new Color().fromBufferAttribute(color, 0);
    const body = Array.from({ length: pos.count }, (_, i) => i)
      .filter((i) => Math.abs(pos.getZ(i)) < 0.1 && pos.getY(i) > 0.25)
      .filter((i) => new Color().fromBufferAttribute(color, i).equals(coat))
      .map((i) => pos.getX(i));
    return Math.max(...body) - Math.min(...body);
  };
  expect(bodyWidth(red) / bodyWidth(white)).toBeCloseTo(1.5, 6);
  expect(new Color().fromBufferAttribute(red.mesh.geometry.getAttribute("color"), 0).getHex()).toBe(
    0xd86b32,
  );
  expect(
    new Color().fromBufferAttribute(white.mesh.geometry.getAttribute("color"), 0).getHex(),
  ).toBe(0xffffff);
});

it("swings diagonal leg pairs and the tail, then lowers the hips and folds the rear legs", () => {
  const { mesh, pose } = createCatModel("red");
  const [body, tail, frontLeft, frontRight, rearLeft, rearRight] = mesh.skeleton.bones;
  pose(Math.PI / 2, false);
  expect(body?.position.y).toBe(0);
  expect(frontLeft?.rotation.x).toBe(0.36);
  expect(frontRight?.rotation.x).toBe(-0.36);
  expect(rearLeft?.rotation.x).toBe(-0.36);
  expect(rearRight?.rotation.x).toBe(0.36);
  expect(tail?.rotation.y).toBe(0.3);

  pose(Math.PI / 2, true);
  expect(body?.position.y).toBe(-0.06);
  expect(frontLeft?.rotation.x).toBe(-0.12);
  expect(frontRight?.rotation.x).toBe(-0.12);
  expect(rearLeft?.rotation.x).toBe(-1);
  expect(rearRight?.rotation.x).toBe(-1);
  expect(tail?.rotation.y).toBe(0.6);
});

it.each(["red", "white"] as const)("keeps the %s cat above the ground in the sit pose", (coat) => {
  const { mesh, pose } = createCatModel(coat);
  const vertex = new Vector3();
  pose(0, true);
  mesh.updateMatrixWorld(true);
  let lowest = Infinity;
  for (let i = 0; i < mesh.geometry.getAttribute("position").count; i++) {
    lowest = Math.min(lowest, mesh.getVertexPosition(i, vertex).y);
  }
  expect(lowest).toBeGreaterThanOrEqual(-1e-6);
  expect(lowest).toBeLessThan(0.03);
});

it.each(["red", "white"] as const)("bounds the %s cat throughout its gait and sitting", (coat) => {
  const { mesh, pose } = createCatModel(coat);
  const vertex = new Vector3();
  const vertexCount = mesh.geometry.getAttribute("position").count;

  function horizontalReach(phase: number, sitting: boolean) {
    pose(phase, sitting);
    mesh.updateMatrixWorld(true);
    let reach = 0;
    for (let i = 0; i < vertexCount; i++) {
      mesh.getVertexPosition(i, vertex);
      reach = Math.max(reach, Math.hypot(vertex.x, vertex.z));
    }
    return reach;
  }

  expect(horizontalReach(0, true)).toBeLessThan(CAT_RADIUS);
  for (let phase = 0; phase < 32; phase++) {
    expect(horizontalReach((phase * Math.PI) / 16, false)).toBeLessThan(CAT_RADIUS);
  }
});
