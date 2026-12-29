// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057: the airplane model, and the ball that stands for it in contacts.
import { Mesh, type MeshBasicMaterial, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { DAY, light } from "../../../src/look/light";
import { PLANE_RADIUS } from "../../../src/plane/flight";
import { createPlaneModel } from "../../../src/plane/model";

const pose = { x: 1, y: 2, z: 3, heading: 0, pitch: 0, bank: 0 };
function points(model: ReturnType<typeof createPlaneModel>) {
  model.group.updateMatrixWorld(true);
  const all: Vector3[] = [];
  model.group.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const position = (part as Mesh).geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      all.push(new Vector3().fromBufferAttribute(position, i).applyMatrix4(part.matrixWorld));
    }
  });
  return all;
}

afterEach(() => {
  light.set(DAY);
});

describe("REQ-057 airplane model", () => {
  it("lies inside the ball of the contacts, however the propeller stands", () => {
    const model = createPlaneModel();
    for (let frame = 0; frame < 12; frame++) {
      model.update(pose, 1, 0.017);
      const centre = new Vector3(1, 2, 3);
      expect(Math.max(...points(model).map((p) => p.distanceTo(centre)))).toBeLessThan(
        PLANE_RADIUS,
      );
    }
  });

  it("is about 2 m wide, longer than high, and light to draw", () => {
    const model = createPlaneModel();
    const all = points(model);
    const size = (axis: "x" | "y" | "z") =>
      Math.max(...all.map((p) => p[axis])) - Math.min(...all.map((p) => p[axis]));
    expect(size("x")).toBeGreaterThan(1.8);
    expect(size("z")).toBeGreaterThan(1.4);
    expect(size("y")).toBeLessThan(size("z"));
    let meshes = 0;
    let triangles = 0;
    model.group.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      const { geometry } = part as Mesh;
      meshes++;
      triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
    });
    expect(meshes).toBeLessThanOrEqual(3);
    expect(triangles).toBeLessThan(2500);
  });

  it("points its nose along the heading, up in a climb, and drops the right wing in a right turn", () => {
    const { group, update } = createPlaneModel();
    const nose = () => group.localToWorld(new Vector3(0, 0, 1)).sub(group.position);
    update({ ...pose, heading: Math.PI / 2 }, 0, 0);
    group.updateMatrixWorld(true);
    expect(nose().x).toBeCloseTo(1, 10);
    update({ ...pose, pitch: 0.3 }, 0, 0);
    group.updateMatrixWorld(true);
    expect(nose().y).toBeCloseTo(Math.sin(0.3), 10);
    update({ ...pose, bank: 0.4 }, 0, 0);
    group.updateMatrixWorld(true);
    // Heading 0 looks along +z, so the right wing points to -x.
    expect(group.localToWorld(new Vector3(-1, 0, 0)).y - 2).toBeCloseTo(-Math.sin(0.4), 10);
  });

  it("REQ-075 has a disc of the propeller that does not shine at night", () => {
    const { group } = createPlaneModel();
    const disc = group.children[2] as Mesh;
    const { color } = disc.material as MeshBasicMaterial;
    const day = color.g;
    // What three.js does just before it draws the disc.
    const draw = () => {
      (disc.onBeforeRender as unknown as () => void)();
    };
    draw();
    expect(color.g).toBe(day);
    light.set({ unlit: 0.25 });
    draw();
    expect(color.g).toBeCloseTo(day / 4, 12);
  });

  it("turns the propeller, faster with more power", () => {
    const { propeller, update } = createPlaneModel();
    update(pose, 0.3, 0.01);
    const slow = propeller.rotation.z;
    expect(slow).toBeGreaterThan(0);
    update(pose, 1, 0.01);
    expect(propeller.rotation.z - slow).toBeGreaterThan(slow);
  });
});
