// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: a sort of the trees costs what changes, not what stands.
import {
  Frustum,
  InstancedMesh,
  PerspectiveCamera,
  Texture,
  Vector3,
  type BufferAttribute,
  type Mesh,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { createTreeMeshes } from "../../../src/trees";
import { createTreeInstances } from "../../../src/trees/instances";
import type { TreeRecord } from "../../../src/trees/instances";
import { lodLevel, SHADOW_DISTANCE } from "../../../src/trees/lod";
import { treeVariants } from "../../../src/trees/variants";
import { farTrees, uploadMarks } from "./farPicture";

const image = { width: 1024, height: 1024 };
const textures = () => ({ broadleaf: new Texture(image), conifer: new Texture(image) });

/** A forest of 60 x 60 trees, 15 m apart: 885 m on each side. */
const forest: TreeRecord[] = Array.from({ length: 3600 }, (_, i) => ({
  x: (i % 60) * 15 - 442,
  z: Math.floor(i / 60) * 15 - 442,
  height: 8 + (i % 13),
  kind: i % 3 === 0 ? 1 : 0,
}));
const flat = () => 0;
const standing = createTreeInstances(forest, flat);

/** The place of a tree as one number: they stand on whole metres. */
const place = (x: number, z: number) => (x + 1000) * 10_000 + z + 1000;
const byValue = (a: number, b: number) => a - b;

/** The places of the trees each mesh draws, sorted: the order of the slots does not count. */
function drawn(meshes: readonly Mesh[]) {
  const places = (mesh: Mesh) => {
    if (!(mesh instanceof InstancedMesh))
      return farTrees(mesh).map(({ matrix }) => place(matrix[12] as number, matrix[14] as number));
    const { array } = mesh.instanceMatrix;
    return Array.from({ length: mesh.count }, (_, i) =>
      place(array[i * 16 + 12] as number, array[i * 16 + 14] as number),
    );
  };
  return Object.fromEntries(meshes.map((mesh) => [mesh.name, places(mesh).sort(byValue)]));
}

/** What each mesh has to draw from `eye`, by measuring every tree. */
function wanted(meshes: readonly Mesh[], eye: Vector3) {
  const lists: Record<string, number[]> = Object.fromEntries(meshes.map(({ name }) => [name, []]));
  for (const { centre, variant } of standing) {
    const at = place(centre.x, centre.z);
    const name = treeVariants[variant]?.name;
    const lod = lodLevel(eye.distanceTo(centre));
    lists[lod === 3 ? "impostors" : `${name} lod${lod}`]?.push(at);
    if (Math.hypot(centre.x - eye.x, centre.z - eye.z) < SHADOW_DISTANCE)
      lists[`${name} shadow`]?.push(at);
  }
  for (const list of Object.values(lists)) list.sort(byValue);
  return lists;
}

/** Slots marked for upload in all meshes; marks are cleared as three.js does. */
function uploadedSlots(meshes: readonly Mesh[]) {
  let slots = 0;
  for (const mesh of meshes) {
    const near = mesh instanceof InstancedMesh;
    const buffer = near ? mesh.instanceMatrix : (mesh.geometry.index as BufferAttribute);
    for (const { count } of buffer.updateRanges) slots += count / (near ? 16 : 6);
    buffer.clearUpdateRanges();
  }
  return slots;
}

describe("sorting the trees by distance (REQ-073)", () => {
  it("draws the same trees as a full sort on every step of a drive, a flight and a jump", () => {
    const { meshes, updateLod } = createTreeMeshes(forest, flat, textures());
    const path = [
      ...Array.from({ length: 25 }, (_, i) => new Vector3(-200 + i * 11, 2, i * 5)),
      ...Array.from({ length: 12 }, (_, i) => new Vector3(80 - i * 30, 2 + i * 20, 120)),
      new Vector3(430, 3, -430),
      new Vector3(5000, 3, 0),
      new Vector3(0, 3, 0),
    ];
    for (const eye of path) {
      updateLod(eye);
      expect(drawn(meshes)).toEqual(wanted(meshes, eye));
    }
  });

  it("keeps the colour and the variant with each tree when slots move", () => {
    const { meshes, updateLod } = createTreeMeshes(forest, flat, textures());
    for (let i = 0; i < 30; i++) updateLod(new Vector3(i * 11, 2, 0));
    const impostors = meshes.find(({ name }) => name === "impostors") as Mesh;
    const byMatrix = new Map(
      standing.map((tree) => [tree.matrix.toArray().map(Math.fround).join(" "), tree]),
    );
    const far = farTrees(impostors);
    expect(far.length).toBeGreaterThan(1000);
    for (const { matrix, tint, variant } of far) {
      const tree = byMatrix.get(matrix.join(" "));
      expect(variant).toBe(tree?.variant);
      expect(tint).toEqual(tree?.colour.toArray().map(Math.fround));
    }
  });

  it("uploads and measures only the trees near a limit after a step of 2 m", () => {
    const { meshes, updateLod } = createTreeMeshes(forest, flat, textures());
    updateLod(new Vector3(0, 2, 0));
    expect(uploadedSlots(meshes)).toBeGreaterThan(3600);
    updateLod(new Vector3(2.1, 2, 0));
    uploadedSlots(meshes);
    const measured = vi.spyOn(Vector3.prototype, "distanceTo");
    updateLod(new Vector3(4.2, 2, 0));
    // Two slots of matrices at most for each tree that changes: the new place and the gap.
    const changes = standing.filter(({ centre }) => {
      const [a, b] = [new Vector3(2.1, 2, 0), new Vector3(4.2, 2, 0)] as const;
      const across = (eye: Vector3) => Math.hypot(centre.x - eye.x, centre.z - eye.z);
      return (
        lodLevel(a.distanceToSquared(centre) ** 0.5) !==
          lodLevel(b.distanceToSquared(centre) ** 0.5) ||
        across(a) < SHADOW_DISTANCE !== across(b) < SHADOW_DISTANCE
      );
    }).length;
    expect(changes).toBeGreaterThan(5);
    expect(uploadedSlots(meshes)).toBeLessThanOrEqual(changes * 4);
    // 196 cells and the trees of the cells that a limit crosses; before, all 3,600 trees.
    expect(measured.mock.calls.length).toBeLessThan(1800);
    measured.mockRestore();
  });

  describe("with a camera", () => {
    const view = new PerspectiveCamera(60, 16 / 9, 0.1, 3000);
    const look = (x: number, angle: number) => {
      view.position.set(x, 2, 0);
      view.lookAt(x + Math.cos(angle), 2, Math.sin(angle));
      return view;
    };

    it("draws after many turns and ways what it draws at first sight", () => {
      const { meshes, updateLod } = createTreeMeshes(forest, flat, textures());
      // On the spot, on the way, a jump beyond the forest and back, and always another direction.
      const path = [0, 0, 1, 9, 9, 60, 1500, 1500, 60, 60, -300, 0, 0];
      path.forEach((x, i) => {
        updateLod(look(x, i * 1.3).position, view);
        if (i % 3 !== 0) return;
        const fresh = createTreeMeshes(forest, flat, textures());
        fresh.updateLod(view.position, view);
        expect(drawn(meshes)).toEqual(drawn(fresh.meshes));
      });
    });

    it("asks only for the squares that have near trees while it turns on the spot", () => {
      const { updateLod } = createTreeMeshes(forest, flat, textures());
      const asked = vi.spyOn(Frustum.prototype, "intersectsSphere");
      const count = (x: number, angle: number) => {
        asked.mockClear();
        updateLod(look(x, angle).position, view);
        return asked.mock.calls.length;
      };
      expect(count(-440, 0)).toBe(196);
      // A quarter of a circle of 250 m round the edge of the forest, in squares of 64 m.
      const near = count(-440, 1);
      expect(near).toBeGreaterThan(20);
      expect(near).toBeLessThan(60);
      expect(count(5000, 0)).toBeGreaterThan(0);
      expect(count(5000, 1)).toBe(0);
      asked.mockRestore();
    });
  });

  it("does nothing on a second sort from the same place", () => {
    const { meshes, updateLod } = createTreeMeshes(forest, flat, textures());
    const versions = () => meshes.map(uploadMarks);
    updateLod(new Vector3(0, 2, 0));
    const first = versions();
    updateLod(new Vector3(0, 4.5, 0));
    updateLod(new Vector3(0, 2, 0));
    const again = versions();
    updateLod(new Vector3(0, 2, 0));
    expect(versions()).toEqual(again);
    expect(again.length).toBe(first.length);
  });
});
