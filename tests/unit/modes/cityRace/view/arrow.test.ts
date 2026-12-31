// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the arrow above a racer points straight to their next arch, and only their camera sees it.
import {
  AdditiveBlending,
  Matrix3,
  Matrix4,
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

/** The places of all corners of a mesh, in its own space. */
function cornersOf({ geometry }: Mesh) {
  const places = geometry.getAttribute("position");
  return Array.from({ length: places.count }, (_, i) =>
    new Vector3().fromBufferAttribute(places, i),
  );
}

/** What the material of the body adds to the shader of three.js. */
function shaderOf(material: MeshBasicMaterial) {
  const shader = { vertexShader: "void main() {\n#include <project_vertex>\n}" };
  material.onBeforeCompile(
    shader as WebGLProgramParametersWithUniforms,
    undefined as unknown as WebGLRenderer,
  );
  return shader.vertexShader;
}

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
    // The eye is its "up", so the arrow does not spin about its way when it turns.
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
    expect(side * straight.dot(away)).toBeCloseTo(Math.cos(0.8), 6);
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
    // About a fifth of the height of a half: large, and the road ahead stays in sight.
    expect(sizeFrom(8)).toBeCloseTo(1 / 30, 6);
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
    const { arrow, body } = built();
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
    const rows = () => cornersOf(body).map((at) => body.localToWorld(at).project(eye).y);
    // The coloured frame of the half takes 4 of its 400 pixels.
    const frame = 1 - (2 * 4) / 400;
    expect(Math.max(...rows())).toBeLessThan(frame);
    // The road ahead and the arch stay in sight below it.
    expect(Math.min(...rows())).toBeGreaterThan(0.54);
    // One that points back at the eye has the rim of its shaft on top.
    const { y } = arrow.group.position;
    arrow.point(roof, { x: 10, y: 3, z: -200 }, eye, false);
    arrow.group.updateMatrixWorld();
    expect(Math.max(...rows())).toBeLessThan(frame);
    expect(arrow.group.position.y).toBe(y);
    expect(arrow.group.position.y < height + ARROW_ABOVE - 1e-9).toBe(lowered);
    expect(arrow.group.position.x).toBeCloseTo(10, 9);
  });

  it("is a solid body: as thick as it is wide, along its whole length", () => {
    const places = cornersOf(built().body);
    const most = (of: Vector3[], side: "x" | "y") =>
      Math.max(...of.map((at) => Math.abs(at[side])));
    const tail = places.filter(({ z }) => z < -1.6);
    for (const part of [places, tail]) expect(most(part, "y") / most(part, "x")).toBeCloseTo(1, 6);
    expect(most(places, "y")).toBeGreaterThan(2 * most(tail, "y"));
  });

  it("has its tip in front and its widest part behind the tip", () => {
    const places = cornersOf(built().body);
    const front = Math.max(...places.map(({ z }) => z));
    for (const { x, y } of places.filter(({ z }) => z > front - 1e-6))
      expect(Math.hypot(x, y)).toBeCloseTo(0, 6);
    expect(front).toBeGreaterThan(1);
    expect(Math.max(...places.map(({ x }) => x))).toBeGreaterThan(0.8);
    // It turns about its middle, so it stays above the racer.
    expect(Math.min(...places.map(({ z }) => z))).toBeCloseTo(-front, 0);
  });

  it("is closed: a dark edge from inside, and the neon arrow from outside", () => {
    const { geometry } = built().body;
    const { index, attributes } = geometry;
    const colours = attributes.color;
    if (!index || !colours) throw new Error("no arrow");
    const places = cornersOf(built().body);
    const half = index.count / 2;
    // One mesh is one draw call, and it is small.
    expect(index.count / 3).toBeLessThanOrEqual(300);
    expect(geometry.groups).toEqual([]);
    /** The volume (m³) inside the faces of one arrow; below 0 when they look inwards. */
    const volume = (from: number) => {
      let sum = 0;
      for (let i = from; i < from + half; i += 3) {
        const [a, b, c] = [0, 1, 2].map((at) => places[index.getX(i + at)] as Vector3);
        if (a && b && c) sum += a.dot(b.clone().cross(c)) / 6;
      }
      return sum;
    };
    // A cone of 2.05 m on a shaft of 1.45 m, both with sixteen sides.
    const round = (radius: number) => 8 * Math.sin(Math.PI / 8) * radius ** 2;
    expect(volume(half)).toBeCloseTo((round(0.8) * 2.05) / 3 + round(0.34) * 1.45, 5);
    expect(volume(0)).toBeLessThan(-volume(half));
    const green = (corner: number) => colours.getY(corner);
    const corners = Array.from({ length: places.length / 2 }, (_, i) => i);
    expect(Math.max(...corners.map(green))).toBeLessThan(0.02);
    expect(corners.map((i) => green(places.length / 2 + i))).toEqual(corners.map(() => 1));
  });

  it.each([
    ["ahead", { x: 10, y: 3, z: 200 }],
    ["to the left", { x: 90, y: 3, z: 20 }],
    ["to the right", { x: -70, y: 3, z: 20 }],
    ["behind", { x: 10, y: 3, z: -200 }],
    ["up a hill", { x: 40, y: 60, z: 60 }],
  ])("has a bright and a dark side for the eye on the way %s", (_name, to) => {
    const { arrow, body, materials } = built();
    const eye = new PerspectiveCamera(28, 1280 / 400);
    eye.position.set(10, 2.45, 11);
    eye.lookAt(10, 1.22, 20);
    eye.updateMatrixWorld();
    arrow.point(ROOF, to, eye, false);
    arrow.group.updateMatrixWorld();
    // The shader takes the light and the share of the shade as numbers.
    const shader = shaderOf(materials.body);
    const light = new Vector3(
      ...((/vec3\(([^)]+)\)/.exec(shader)?.[1] ?? "").split(",").map(Number) as [number]),
    );
    const shade = Number(/mix\(([\d.]+), 1\.0, lit\)/.exec(shader)?.[1]);
    expect(light.length()).toBeCloseTo(1, 6);
    expect(light.x).toBeLessThan(0);
    expect(Math.min(light.y, light.z)).toBeGreaterThan(0);
    const turned = new Matrix3().getNormalMatrix(
      new Matrix4().multiplyMatrices(eye.matrixWorldInverse, body.matrixWorld),
    );
    const normals = body.geometry.getAttribute("normal");
    const middle = arrow.group.position.clone().applyMatrix4(eye.matrixWorldInverse).negate();
    const seen = Array.from({ length: normals.count / 2 }, (_, i) =>
      new Vector3()
        .fromBufferAttribute(normals, normals.count / 2 + i)
        .applyMatrix3(turned)
        .normalize(),
    ).filter((normal) => normal.dot(middle.normalize()) > 0.1);
    const bright = seen.map((normal) => shade + (1 - shade) * Math.max(normal.dot(light), 0));
    expect(Math.max(...bright)).toBeGreaterThan(0.85);
    expect(Math.min(...bright)).toBeLessThan(0.45);
    // Neon green in the shade too.
    expect(shade).toBeGreaterThan(0.15);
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
    // The whole depth of the scene goes into the nearest twentieth.
    const [, z, w] =
      /gl_Position\.z = ([\d.]+) \* gl_Position\.z - ([\d.]+) \* gl_Position\.w;/.exec(
        shaderOf(materials.body),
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
