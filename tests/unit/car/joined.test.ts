// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: parts of one material in one draw call, on their own arrays.
import {
  Bone,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { joinParts } from "../../../src/car/joined";

const NOBODY: ReadonlySet<Mesh> = new Set();
const options = () => ({ attributes: ["position"], bounds: new Sphere(new Vector3(), 9) });

/** A part of `corners` corners, each at its number; with an index if one is given. */
function part(corners: number, index?: number[]): Mesh {
  const geometry = new BufferGeometry();
  const places = Float32Array.from({ length: 3 * corners }, (_, i) => Math.floor(i / 3));
  geometry.setAttribute("position", new BufferAttribute(places, 3));
  if (index) geometry.setIndex(index);
  return new Mesh(geometry, new MeshBasicMaterial());
}
const indexOf = ({ geometry }: Mesh) => geometry.index as BufferAttribute;
const listOf = (mesh: Mesh) => [...indexOf(mesh).array];

describe("REQ-073 joined parts", () => {
  it("draw themselves until they are shown, then one mesh draws all", () => {
    const parts = [part(3), part(4, [0, 1, 2, 2, 3, 0])];
    const { mesh, show } = joinParts(parts, options());
    expect([mesh.visible, ...parts.map(({ layers }) => layers.mask)]).toEqual([false, 1, 1]);
    expect(mesh.material).toBe(parts[0]?.material);
    expect(listOf(mesh)).toEqual([0, 1, 2, 3, 4, 5, 5, 6, 3]);
    show(NOBODY);
    expect([mesh.visible, ...parts.map(({ layers }) => layers.mask)]).toEqual([true, 0, 0]);
    // Nothing has changed, so nothing goes to the graphics card a second time.
    expect([indexOf(mesh).version, indexOf(mesh).updateRanges]).toEqual([0, []]);
  });

  it("leave out what is hidden or stands apart, and take it back", () => {
    const parts = [part(3), part(4, [0, 1, 2, 2, 3, 0]), part(3)] as [Mesh, Mesh, Mesh];
    const { mesh, show } = joinParts(parts, options());
    parts[0].visible = false;
    mesh.layers.set(2);
    show(new Set([parts[1]]));
    expect(listOf(mesh)).toEqual([0, 0, 0, 3, 3, 3, 3, 3, 3, 7, 8, 9]);
    expect(parts.map(({ layers }) => layers.mask)).toEqual([0, 4, 0]);
    expect(indexOf(mesh).updateRanges).toEqual([
      { start: 0, count: 3 },
      { start: 3, count: 6 },
    ]);
    parts[0].visible = true;
    show(NOBODY);
    expect(listOf(mesh)).toEqual([0, 1, 2, 3, 4, 5, 5, 6, 3, 7, 8, 9]);
    expect(parts.map(({ layers }) => layers.mask)).toEqual([0, 0, 0]);
    // The same stretches wait only once.
    expect(indexOf(mesh).updateRanges).toHaveLength(2);
  });

  it("move with the corners of their parts, and only these are sent", () => {
    const parts = [part(3), part(4)] as [Mesh, Mesh];
    const { mesh, show } = joinParts(parts, options());
    show(NOBODY);
    const own = parts[1].geometry.getAttribute("position") as BufferAttribute;
    own.setXYZ(2, 7, 8, 9);
    own.needsUpdate = true;
    const all = mesh.geometry.getAttribute("position") as BufferAttribute;
    expect([all.getX(5), all.getY(5), all.getZ(5)]).toEqual([7, 8, 9]);
    show(NOBODY);
    expect(all.updateRanges).toEqual([{ start: 9, count: 12 }]);
    const { version } = all;
    show(NOBODY);
    expect(all.version).toBe(version);
  });

  it("hold every order in the index, and hide a part in each", () => {
    const parts = [part(3), part(3)] as [Mesh, Mesh];
    const orders = [
      [0, 1],
      [1, 0],
    ];
    const { mesh, show } = joinParts(parts, { ...options(), orders });
    expect(listOf(mesh)).toEqual([0, 1, 2, 3, 4, 5, 3, 4, 5, 0, 1, 2]);
    parts[1].visible = false;
    show(NOBODY);
    expect(listOf(mesh)).toEqual([0, 1, 2, 3, 3, 3, 3, 3, 3, 0, 1, 2]);
  });

  it.each([
    [65_535, Uint16Array],
    [65_538, Uint32Array],
  ])("reach all of %i corners", (corners, kind) => {
    const { mesh } = joinParts([part(corners - 3), part(3)], options());
    expect(indexOf(mesh).array).toBeInstanceOf(kind);
    expect(listOf(mesh).slice(-3)).toEqual([corners - 3, corners - 2, corners - 1]);
  });

  it("follow a bone each", () => {
    const parts = [0, 1].map(() => new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial()));
    const bones = [new Bone(), new Bone()] as const;
    const skeleton = new Skeleton([...bones], [new Matrix4(), new Matrix4()]);
    const { mesh } = joinParts(parts, { ...options(), skeleton });
    bones[1].matrixWorld.makeTranslation(5, 0, 0);
    // The place of the whole does not change what the bones say.
    if (!(mesh instanceof SkinnedMesh)) throw new Error("no bones");
    mesh.position.x = 100;
    mesh.updateMatrixWorld(true);
    const reach = (corner: number) => mesh.getVertexPosition(corner, new Vector3()).x;
    const corners = Array.from({ length: 24 }, (_, i) => i);
    expect(Math.max(...corners.map(reach))).toBe(1);
    expect(Math.min(...corners.map((i) => reach(24 + i)))).toBe(4);
    expect(mesh.boundingSphere?.radius).toBe(9);
  });
});
