// SPDX-License-Identifier: GPL-3.0-or-later
import { Color, Mesh, SkinnedMesh, Vector3 } from "three";
import { expect, it } from "vitest";
import {
  BOUND_HEIGHT,
  BOUND_LENGTH,
  BOUND_PACE,
  CAT_RADIUS,
  boundLift,
  createCatModel,
} from "../../../src/cats/model";

it("builds each cat as one vertex-coloured draw and gives the red cat a 50% wider body", () => {
  const red = createCatModel("red");
  const white = createCatModel("white");

  for (const cat of [red, white]) {
    expect(cat.mesh).toBeInstanceOf(SkinnedMesh);
    expect(cat.mesh.castShadow).toBe(true);
    const renderables: Mesh[] = [];
    cat.mesh.traverseVisible((child) => {
      if (child instanceof Mesh) renderables.push(child as Mesh);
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

it("stretches the legs forward and back in a bounding leap (REQ-047)", () => {
  const { mesh, pose } = createCatModel("white");
  const [body, tail, frontLeft, frontRight, rearLeft, rearRight] = mesh.skeleton.bones;
  pose(Math.PI / 2, false, 1);
  expect([frontLeft, frontRight, rearLeft, rearRight].map((leg) => leg?.rotation.x)).toEqual([
    -0.8, -0.8, 0.8, 0.8,
  ]);
  expect(body?.position.y).toBe(0);
  expect(tail?.rotation.y).toBe(0.3);
  pose(Math.PI / 2, false, 0.5);
  expect(frontLeft?.rotation.x).toBeCloseTo(0.5 * 0.36 - 0.5 * 0.8, 12);
  expect(rearLeft?.rotation.x).toBeCloseTo(-0.5 * 0.36 + 0.5 * 0.8, 12);
  // A sitting cat does not leap.
  pose(Math.PI / 2, true, 1);
  expect(rearLeft?.rotation.x).toBe(-1);
});

it.each(["red", "white"] as const)("bounds the %s cat in the stretched leap", (coat) => {
  const { mesh, pose } = createCatModel(coat);
  const vertex = new Vector3();
  pose(0, false, 1);
  mesh.updateMatrixWorld(true);
  let reach = 0;
  for (let i = 0; i < mesh.geometry.getAttribute("position").count; i++) {
    mesh.getVertexPosition(i, vertex);
    reach = Math.max(reach, Math.hypot(vertex.x, vertex.z));
  }
  expect(reach).toBeLessThan(CAT_RADIUS);
});

it("lifts a bounding cat in arcs of 0.25 m over each 1.1 m, and not otherwise", () => {
  expect([BOUND_HEIGHT, BOUND_LENGTH, BOUND_PACE]).toEqual([0.25, 1.1, 2]);
  expect(boundLift(0, 4, true)).toBe(0);
  expect(boundLift(BOUND_LENGTH / 2, 4, true)).toBeCloseTo(0.25, 12);
  expect(boundLift(BOUND_LENGTH * 2.25, 2, true)).toBeCloseTo(0.25 * Math.SQRT1_2, 12);
  expect(boundLift(BOUND_LENGTH / 2, 4, false)).toBe(0);
});

it("flattens the leaps of a cat slower than 2 m/s", () => {
  expect(boundLift(BOUND_LENGTH / 2, 1, true)).toBeCloseTo(0.125, 12);
  expect(boundLift(BOUND_LENGTH / 2, 0, true)).toBe(0);
});
