// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the arrow above a racer points straight to their next arch, and only their camera sees it.
import {
  AdditiveBlending,
  Mesh,
  PerspectiveCamera,
  Vector3,
  type MeshBasicMaterial,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from "three";
import { describe, expect, it, vi } from "vitest";
import {
  ARROW_ABOVE,
  arrowLayer,
  arrowMaterials,
  createArrow,
} from "../../../../../src/modes/cityRace/view/arrow";
import * as shadows from "../../../../../src/shadows";

function built(racer = 0) {
  const materials = arrowMaterials();
  const arrow = createArrow(racer, materials);
  const [halo, body] = arrow.group.children.filter((child): child is Mesh => child instanceof Mesh);
  if (!halo || !body) throw new Error("not two meshes");
  const camera = new PerspectiveCamera();
  // Behind the racer and above.
  camera.position.set(10, 5, 13);
  return { materials, arrow, halo, body, camera };
}
const ROOF = { x: 10, y: 1.5, z: 20 };

describe("the arrow", () => {
  it.each([
    ["ahead", { x: 10, y: 1.5 + ARROW_ABOVE, z: 90 }],
    ["behind and aside", { x: -40, y: 2, z: -60 }],
    ["up a hill", { x: 60, y: 30, z: 20 }],
    ["below", { x: 13, y: -8, z: 24 }],
  ])("stands above the racer and points straight to a gate %s", (_name, to) => {
    const { arrow, camera } = built();
    arrow.point(ROOF, to, camera, false);
    const { position, quaternion } = arrow.group;
    expect(position.toArray()).toEqual([10, 1.5 + ARROW_ABOVE, 20]);
    const wanted = new Vector3(to.x, to.y, to.z).sub(position).normalize();
    const way = new Vector3(0, 0, 1).applyQuaternion(quaternion);
    expect(way.distanceTo(wanted)).toBeLessThan(1e-6);
    // It rolls about its way until its flat side looks to the eye, so nobody sees only its edge.
    const eye = camera.position.clone().sub(position).normalize();
    expect(new Vector3(1, 0, 0).applyQuaternion(quaternion).dot(eye)).toBeCloseTo(0, 6);
    expect(new Vector3(0, 1, 0).applyQuaternion(quaternion).dot(eye)).toBeGreaterThan(0.2);
  });

  it("is as large in the picture of a walker as in that of a driver", () => {
    const { arrow, camera } = built();
    const sizeFrom = (metres: number) => {
      camera.position.set(ROOF.x, ROOF.y + ARROW_ABOVE, ROOF.z - metres);
      arrow.point(ROOF, { x: 10, y: 6, z: 90 }, camera, false);
      return arrow.group.scale.x / metres;
    };
    expect(sizeFrom(4)).toBeCloseTo(sizeFrom(8), 6);
    // A camera in the arrow would leave nothing of it.
    camera.position.set(ROOF.x, ROOF.y + ARROW_ABOVE, ROOF.z);
    arrow.point(ROOF, { x: 10, y: 6, z: 90 }, camera, false);
    expect(arrow.group.scale.x).toBeGreaterThan(0.1);
  });

  it("has its tip in front and its widest part behind the tip", () => {
    const { array } = built().body.geometry.getAttribute("position");
    const places = Array.from({ length: array.length / 3 }, (_, i) =>
      new Vector3().fromArray(array, 3 * i),
    );
    const front = Math.max(...places.map(({ z }) => z));
    for (const { x } of places.filter(({ z }) => z > front - 1e-6)) expect(x).toBeCloseTo(0, 6);
    expect(front).toBeGreaterThan(1);
    expect(Math.max(...places.map(({ x }) => x))).toBeGreaterThan(0.8);
    // It turns about its middle, so it stays above the racer.
    expect(Math.min(...places.map(({ z }) => z))).toBeCloseTo(-front, 0);
  });

  it("is seen by the camera of its own racer only, and throws no shadow", () => {
    const [red, blue] = [arrowLayer(0), arrowLayer(1)];
    expect(red).not.toBe(blue);
    const taken = Object.entries(shadows).filter(([name]) => name.endsWith("_LAYER"));
    expect(taken.length).toBeGreaterThan(3);
    for (const [, layer] of taken) expect([red, blue]).not.toContain(layer);
    const eye = new PerspectiveCamera();
    eye.layers.enable(red);
    for (const { halo, body } of [built(0)])
      for (const mesh of [halo, body]) {
        expect([eye.layers.test(mesh.layers), mesh.castShadow]).toEqual([true, false]);
        expect(new PerspectiveCamera().layers.test(mesh.layers)).toBe(false);
      }
    expect(eye.layers.test(built(1).body.layers)).toBe(false);
  });

  it("keeps its neon green at night, and then has a halo that faces the eye", () => {
    const { arrow, halo, body, camera, materials } = built();
    camera.position.set(4, 9, -3);
    camera.lookAt(10, 2, 20);
    camera.updateMatrixWorld();
    const to = { x: 80, y: 3, z: 20 };
    arrow.point(ROOF, to, camera, false);
    expect([body.visible, halo.visible]).toEqual([true, false]);
    arrow.point(ROOF, to, camera, true);
    expect(halo.visible).toBe(true);
    arrow.group.updateMatrixWorld();
    const face = new Vector3(0, 0, 1).transformDirection(halo.matrixWorld);
    const back = new Vector3(0, 0, 1).transformDirection(camera.matrixWorld);
    expect(face.distanceTo(back)).toBeLessThan(1e-6);
    for (const { toneMapped, fog } of [materials.body, materials.halo])
      expect([toneMapped, fog]).toEqual([false, false]);
    expect([materials.halo.blending, materials.halo.depthWrite]).toEqual([AdditiveBlending, false]);
  });

  it("lies in front of everything else, after it is drawn, and hides itself only", () => {
    const { materials, body, halo } = built();
    const shader = { vertexShader: "void main() {\n#include <project_vertex>\n}" };
    const compile = (material: MeshBasicMaterial) => {
      material.onBeforeCompile(
        shader as WebGLProgramParametersWithUniforms,
        undefined as unknown as WebGLRenderer,
      );
    };
    compile(materials.body);
    // The whole depth of the scene goes into the nearest twentieth.
    const [, z, w] =
      /gl_Position\.z = ([\d.]+) \* gl_Position\.z - ([\d.]+) \* gl_Position\.w;/.exec(
        shader.vertexShader,
      ) ?? [];
    const depth = (ndc: number) => Number(z) * ndc - Number(w);
    expect([depth(-1), depth(1)].map((value) => Number(value.toFixed(6)))).toEqual([-1, -0.9]);
    expect([materials.body.depthTest, materials.body.transparent]).toEqual([true, true]);
    expect(materials.halo.depthTest).toBe(false);
    expect(body.renderOrder).toBeGreaterThan(halo.renderOrder);
    expect(halo.renderOrder).toBeGreaterThan(9);
  });

  it("goes away without a gate, and comes back", () => {
    const { arrow, camera } = built();
    arrow.point(ROOF, undefined, camera, true);
    expect(arrow.group.visible).toBe(false);
    arrow.point(ROOF, ROOF, camera, true);
    expect(arrow.group.visible).toBe(true);
  });

  it("frees its geometries, but not the materials", () => {
    const { arrow, halo, body, materials } = built();
    const [freed, kept] = [vi.fn(), vi.fn()];
    for (const { geometry } of [halo, body]) geometry.addEventListener("dispose", freed);
    for (const material of Object.values(materials)) material.addEventListener("dispose", kept);
    new Mesh().add(arrow.group);
    arrow.free();
    expect([freed.mock.calls.length, kept.mock.calls.length, arrow.group.parent]).toEqual([
      ...[2, 0, null],
    ]);
  });
});
