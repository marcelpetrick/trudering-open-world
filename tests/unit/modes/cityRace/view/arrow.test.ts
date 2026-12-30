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
    ["to the side and ahead", { x: 80, y: 3, z: 60 }],
    ["behind and to the side", { x: -90, y: 2, z: -10 }],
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

  it.each([
    ["ahead lifts its tip", 90, 1],
    ["behind the eye lowers it", -60, -1],
  ])("of a gate %s, as nobody could read an arrow in the line of the eye", (_name, z, side) => {
    const { arrow, camera } = built();
    const wayTo = (x: number, far = z) => {
      arrow.point(ROOF, { x, y: 1.5 + ARROW_ABOVE, z: far }, camera, false);
      return new Vector3(0, 0, 1).applyQuaternion(arrow.group.quaternion);
    };
    const away = arrow.group.position.clone();
    const straight = wayTo(10);
    away.copy(arrow.group.position).sub(camera.position).normalize();
    expect(side * straight.dot(away)).toBeCloseTo(Math.cos(0.7), 6);
    expect(side * straight.y).toBeGreaterThan(0.2);
    expect(straight.x).toBeCloseTo(0, 6);
    // It still says to which side the way goes, and turns without a jump.
    expect(wayTo(20).x).toBeGreaterThan(0.05);
    expect(wayTo(0).x).toBeLessThan(-0.05);
    let last = wayTo(10);
    for (let x = 10; x < 300; x += 0.5) {
      const next = wayTo(x);
      expect(next.distanceTo(last)).toBeLessThan(0.05);
      last = next.clone();
    }
  });

  it("is as large in the picture of a walker as in that of a driver", () => {
    const { arrow, camera } = built();
    const sizeFrom = (metres: number) => {
      camera.position.set(ROOF.x, ROOF.y + ARROW_ABOVE, ROOF.z - metres);
      arrow.point(ROOF, { x: 10, y: 6, z: 90 }, camera, false);
      return arrow.group.scale.x / metres;
    };
    expect(sizeFrom(8)).toBeCloseTo(sizeFrom(6), 6);
    // A sixth of the height of a half: large, and the road ahead stays in sight.
    expect(sizeFrom(8)).toBeCloseTo(1 / 28.5, 6);
    // A camera in the arrow would leave nothing of it.
    camera.position.set(ROOF.x, ROOF.y + ARROW_ABOVE, ROOF.z);
    arrow.point(ROOF, { x: 10, y: 6, z: 90 }, camera, false);
    expect(arrow.group.scale.x).toBeGreaterThan(0.1);
  });

  it.each([
    ["the car of the start", 1.45, false],
    ["a tank", 2.4, true],
    ["a bus", 3.2, true],
  ])("is whole in the half above %s, in its upper part", (_name, height, lowered) => {
    const { arrow } = built();
    // Half a picture of 1280 x 800 behind the vehicle; the far edges of the road meet in its middle.
    const eye = new PerspectiveCamera(28, 1280 / 400);
    eye.position.set(10, 2.45, 11);
    eye.lookAt(10, 1.22, 20);
    eye.updateMatrixWorld();
    const roof = { x: 10, y: height, z: 20 };
    // Straight ahead its tip is up, and that is its longest way in the picture.
    arrow.point(roof, { x: 10, y: 3, z: 200 }, eye, false);
    arrow.group.updateMatrixWorld();
    const seen = (z: number) => arrow.group.localToWorld(new Vector3(0, 0, z)).project(eye).y;
    expect(seen(2.1)).toBeLessThan(1);
    expect(seen(-2.1)).toBeGreaterThan(0.4);
    expect(arrow.group.position.y < height + ARROW_ABOVE - 1e-9).toBe(lowered);
    expect(arrow.group.position.x).toBeCloseTo(10, 9);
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

  it("is closed: a dark edge from inside, and the neon arrow from outside", () => {
    const { attributes } = built().body.geometry;
    const [places, colours] = [attributes.position, attributes.color];
    if (!places || !colours) throw new Error("no arrow");
    const half = places.count / 2;
    /** The volume (m³) of the faces of one arrow; below 0 when they look inwards. */
    const volume = (from: number) => {
      let sum = 0;
      const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
      for (let i = from; i < from + half; i += 3) {
        [a, b, c].forEach((corner, at) => corner.fromBufferAttribute(places, i + at));
        sum += a.dot(b.clone().cross(c)) / 6;
      }
      return sum;
    };
    // The head is a triangle of 2.1 m by 2.35 m, the shaft 0.8 m by 1.65 m, and both are 0.1 m thick.
    expect(volume(half)).toBeCloseTo((2.1 * 2.35 * 0.5 + 0.8 * 1.65) * 0.1, 6);
    expect(volume(0)).toBeLessThan(-volume(half));
    const green = (corner: number) => colours.getY(corner);
    const corners = Array.from({ length: half }, (_, i) => i);
    expect(Math.max(...corners.map(green))).toBeLessThan(0.02);
    expect(Math.min(...corners.map((i) => green(half + i)))).toBeGreaterThan(0.35);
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
