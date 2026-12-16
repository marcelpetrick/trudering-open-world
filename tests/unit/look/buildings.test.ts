// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { prepareLookBuildings } from "../../../src/look/buildings";

function part(name: string, attributes: Record<string, number> = {}) {
  const geometry = new BoxGeometry(2, 6, 2);
  const count = geometry.getAttribute("position").count;
  for (const [attribute, size] of Object.entries(attributes)) {
    geometry.setAttribute(
      attribute,
      new Float32BufferAttribute(new Float32Array(count * size), size),
    );
  }
  return new Mesh(geometry, new MeshStandardMaterial({ name }));
}

describe("prepareLookBuildings", () => {
  const walls = part("Walls", { color: 4, _building: 1, _storeys: 1 });
  const roofs = part("Roofs", { color: 4 });
  const plinths = part("Plinths", { color: 4 });
  const other = part("Other");
  const keep = other.material;
  const scene = new Group();
  const shell = new Group();
  shell.position.set(10, 0, 0);
  shell.add(walls, roofs);
  scene.add(shell, plinths, other);
  const materials = {
    walls: new MeshBasicMaterial({ name: "look walls" }),
    roofs: new MeshBasicMaterial({ name: "look roofs" }),
    plinths: new MeshBasicMaterial({ name: "look plinths" }),
  };
  const meshes = prepareLookBuildings(scene, materials);

  it("returns every mesh, flattened to triangles with normals, receiving shadows", () => {
    expect(meshes).toEqual([walls, roofs, plinths, other]);
    for (const mesh of meshes) {
      expect(mesh.geometry.index).toBeNull();
      expect(mesh.geometry.getAttribute("position").count).toBe(36);
      expect(mesh.geometry.hasAttribute("normal")).toBe(true);
      expect([mesh.castShadow, mesh.receiveShadow]).toEqual([false, true]);
    }
  });

  it("picks the material by the glTF material name and keeps unknown ones", () => {
    expect(meshes.map((mesh) => mesh.material)).toEqual([
      materials.walls,
      materials.roofs,
      materials.plinths,
      keep,
    ]);
  });

  it("merges the parts of each material into one mesh, so each draws in one call", () => {
    const scene = new Group();
    const first = part("Walls", { color: 4, _building: 1, _storeys: 1 });
    const second = part("Walls", { color: 4, _building: 1, _storeys: 1 });
    const roof = part("Roofs", { color: 4 });
    const shell = new Group();
    shell.position.set(5, 0, 0);
    shell.add(second);
    scene.add(first, shell, roof);
    const merged = prepareLookBuildings(scene, materials);
    expect(merged).toEqual([first, roof]);
    expect(first.geometry.getAttribute("position").count).toBe(72);
    expect(first.geometry.getAttribute("lookFacadeLayout").count).toBe(72);
    expect(second.parent).toBeNull();
    // The second wall keeps its place: it is merged in world space.
    const position = first.geometry.getAttribute("position");
    expect(Math.max(...Array.from({ length: 72 }, (_, vertex) => position.getX(vertex)))).toBe(6);
  });

  it("keeps parts apart when their attributes differ", () => {
    const scene = new Group();
    const coloured = part("Roofs", { color: 4 });
    const plain = part("Roofs");
    scene.add(coloured, plain);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(prepareLookBuildings(scene, materials)).toEqual([coloured, plain]);
    expect(plain.parent).toBe(scene);
    error.mockRestore();
  });

  it("adds the facade layout to walls only, in world space", () => {
    expect(walls.geometry.getAttribute("lookFacadeLayout").count).toBe(36);
    expect(walls.geometry.getAttribute("lookFacadeColor").itemSize).toBe(3);
    expect(roofs.geometry.hasAttribute("lookFacadeLayout")).toBe(false);
    expect(other.geometry.hasAttribute("lookFacadeLayout")).toBe(false);
  });
});
