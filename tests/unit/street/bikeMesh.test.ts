// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-101: how the bicycles in the street are drawn: the paint in the colour of each one, all other
// parts in their own, and each as its place says.
import { Group, Matrix4, Mesh, BoxGeometry, ShaderLib, Vector3, InstancedMesh } from "three";
import type {
  MeshStandardMaterial,
  WebGLProgramParametersWithUniforms,
  WebGLRenderer,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { createBikeMesh, sphereAt, standingMatrix } from "../../../src/street/bikeMesh";

const flat = () => 0;
const bikeAt = (x: number) => {
  const matrix = standingMatrix({ x, z: 0, heading: 0 }, flat);
  return { ...sphereAt(matrix), matrix, hex: 0xff0000 };
};

const meshesOf = (group: Group) =>
  group.children.filter((part): part is InstancedMesh => part instanceof InstancedMesh);

describe("REQ-101 the picture of the bicycles", () => {
  const cat = new Group();
  const root = new Group().add(new Mesh(new BoxGeometry(1, 1, 1)), cat);
  const bikes = [bikeAt(0), bikeAt(50)];
  const mesh = createBikeMesh(root, cat, bikes, () => bikes);
  const meshes = meshesOf(mesh.group);

  it("is two meshes with one material, so one shader and at most two draw calls", () => {
    expect(meshes.map(({ name }) => name)).toEqual(["bicycles near", "bicycles far away"]);
    expect(new Set(meshes.map(({ material }) => material)).size).toBe(1);
    mesh.look({}, new Vector3(0, 1, 5), () => true);
    expect(meshes.map(({ count }) => count)).toEqual([1, 1]);
  });

  it("keeps the full shape in the picture while none is near, so its shadow shader comes at the start", () => {
    mesh.look({}, new Vector3(500, 1, 0), () => true);
    expect(meshes.map(({ count, visible }) => [count, visible])).toEqual([
      [0, true],
      [0, false],
    ]);
  });

  it("says when the shadow has been drawn once, as that builds its shader", async () => {
    const drawn = vi.fn();
    void mesh.shaded.then(drawn);
    await Promise.resolve();
    expect(drawn).not.toHaveBeenCalled();
    (meshes[0]?.onAfterShadow as unknown as () => void)();
    await mesh.shaded;
    expect(drawn).toHaveBeenCalledOnce();
  });

  it("gives the full shape to those in view, before nearer ones behind the camera", () => {
    const row = [-2, -1, 1, 2, 3, 6, 7].map(bikeAt);
    const many = createBikeMesh(root, cat, row, () => row);
    const [near] = meshesOf(many.group);
    const shown = () =>
      Array.from({ length: near?.count ?? 0 }, (_, slot) => {
        const at = new Matrix4();
        near?.getMatrixAt(slot, at);
        return at.elements[12];
      });
    const eye = new Vector3(0, 1, 0);
    many.look(many, eye, (x) => x > 5);
    // Two in view, and the two nearest of the others, whose shadows may be in the picture.
    expect(shown()).toEqual([-1, 1, 6, 7]);
    many.look(many, eye, () => true);
    expect(shown()).toEqual([-2, -1, 1, 2]);
  });

  it("gives only the paint the colour of the bicycle", () => {
    const material = meshes[0]?.material as MeshStandardMaterial;
    const shader = { vertexShader: ShaderLib.standard.vertexShader };
    material.onBeforeCompile(
      shader as WebGLProgramParametersWithUniforms,
      undefined as unknown as WebGLRenderer,
    );
    expect(shader.vertexShader).toContain("#include <color_vertex>\n");
    expect(shader.vertexShader).toContain("< 0.999 ) vColor.rgb = color;");
    expect(material.customProgramCacheKey()).toBe("bicycles");
    // A part without colours of its own is paint, which is white. The stand is steel.
    const colours = [...(meshes[0]?.geometry.getAttribute("color").array ?? [])];
    expect(colours.filter((value) => value === 1)).toHaveLength(36 * 3);
    expect(colours.length).toBeGreaterThan(36 * 3);
  });

  it("leans to the side of its stand, and still stands on its wheels", () => {
    const top = (lean?: number) =>
      new Vector3(0, 1, 0).applyMatrix4(
        standingMatrix({ x: 5, z: 7, heading: 0, lean }, flat, new Matrix4()),
      );
    expect(top().toArray()).toEqual([5, 1, 7]);
    expect(top(0.1).x).toBeCloseTo(5 + Math.sin(0.1), 9);
    expect(
      new Vector3().applyMatrix4(standingMatrix({ x: 5, z: 7, heading: 0, lean: 0.1 }, flat)).y,
    ).toBe(0);
  });
});
