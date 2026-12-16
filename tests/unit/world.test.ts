// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  Texture,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { buildWorld, type Manifest } from "../../src/world";

const manifest: Manifest = {
  extent: 4,
  terrain: { width: 2, height: 2, step: 8, xMin: -4, zMin: -4, heightUnit: 0.01 },
  spawn: { player: [1, 2, 3, 0.5], car: [-1, 2, 3, 0.25] },
  files: {
    terrain: "terrain.bin",
    ground: "ground.webp",
    buildings: "buildings.glb",
    trees: "trees.bin",
    collision: "collision.bin",
  },
  attribution: [
    {
      what: "DGM1 terrain",
      text: "Datenquelle: Bayerische Vermessungsverwaltung",
      licence: "CC BY 4.0",
      url: "https://www.geodaten.bayern.de",
    },
  ],
};

function terrainBytes() {
  const data = new DataView(new ArrayBuffer(8));
  [1000, 1000, 1800, 1800].forEach((value, index) => data.setUint16(index * 2, value, true));
  return data.buffer;
}

function treeBytes(kinds: number[]) {
  const data = new DataView(new ArrayBuffer(kinds.length * 8));
  kinds.forEach((kind, index) => {
    data.setInt16(index * 8, 10 * index, true);
    data.setInt16(index * 8 + 2, 0, true);
    data.setUint16(index * 8 + 4, 1200, true);
    data.setUint8(index * 8 + 6, kind);
  });
  return data.buffer;
}

function collisionBytes() {
  const data = new DataView(new ArrayBuffer(4 + 2 + 4 * 8));
  data.setUint32(0, 1, true);
  data.setUint16(4, 4, true);
  [
    [-3, -3],
    [-2, -3],
    [-2, -2],
    [-3, -2],
  ].forEach(([x = 0, z = 0], index) => {
    data.setFloat32(6 + index * 8, x, true);
    data.setFloat32(10 + index * 8, z, true);
  });
  return data.buffer;
}

function buildingScene() {
  const scene = new Group();
  const walls = new Mesh(new BoxGeometry(1, 1, 1));
  const roofGeometry = new BoxGeometry(1, 1, 1).toNonIndexed();
  const count = roofGeometry.getAttribute("position").count;
  roofGeometry.setAttribute("color", new Float32BufferAttribute(new Float32Array(count * 3), 3));
  const roof = new Mesh(roofGeometry);
  scene.add(walls, roof, new Group());
  return { scene, walls, roof };
}

describe("buildWorld", () => {
  const ground = new Texture();
  const buildings = buildingScene();
  const world = buildWorld(manifest, {
    terrain: terrainBytes(),
    ground,
    buildings: buildings.scene,
    trees: treeBytes([0, 1, 1]),
    collision: collisionBytes(),
  });

  it("adds terrain, buildings and one instanced mesh per tree archetype in use", () => {
    expect(world.group.children).toHaveLength(8);
    expect(world.group.children[1]).toBe(buildings.scene);
    const trees = world.group.children.slice(2, 4) as InstancedMesh[];
    expect(trees.map((mesh) => mesh.name)).toEqual(["spruce", "broadleaf"]);
    expect(trees.map((mesh) => mesh.count)).toEqual([1, 2]);
    // Each batch receives shadows; its low-detail child casts them (static shadow map).
    expect(trees.map((mesh) => [mesh.castShadow, mesh.receiveShadow])).toEqual([
      [false, true],
      [false, true],
    ]);
    expect(trees.map((mesh) => mesh.children.map((child) => child.castShadow))).toEqual([
      [true],
      [true],
    ]);
  });

  it("stands each tree on the terrain, scaled to its height", () => {
    const trees = world.group.children[3] as InstancedMesh;
    const matrix = new Matrix4();
    trees.getMatrixAt(1, matrix);
    const position = new Vector3().setFromMatrixPosition(matrix);
    expect(position.x).toBeCloseTo(2, 6);
    expect(position.y).toBeCloseTo(world.heightAt(2, 0), 6);
    expect(new Vector3().setFromMatrixScale(matrix).y).toBeCloseTo(12, 6);
  });

  it("gives walls plaster, roofs their vertex colours, and casts shadows", () => {
    expect(buildings.walls.geometry.index).toBeNull();
    expect(buildings.walls.geometry.hasAttribute("normal")).toBe(true);
    const plaster = buildings.walls.material as MeshStandardMaterial;
    const roof = buildings.roof.material as MeshStandardMaterial;
    expect(plaster.vertexColors).toBe(false);
    expect(roof.vertexColors).toBe(true);
    expect([buildings.walls.castShadow, buildings.roof.castShadow]).toEqual([false, false]);
    expect([buildings.walls.receiveShadow, buildings.roof.receiveShadow]).toEqual([true, true]);
  });

  it("casts building shadows through shadow-only copies per cell (static shadow map)", () => {
    // Both unit boxes straddle x = 0 and z = 0, so their triangles fall into four cells.
    const cells = world.group.children.slice(4) as Mesh[];
    expect(cells).toHaveLength(4);
    const vertices = cells.map((cell) => cell.geometry.getAttribute("position").count);
    expect(vertices.reduce((sum, count) => sum + count, 0)).toBe(72);
    expect(cells.every((cell) => cell.castShadow && cell.layers.mask === 4)).toBe(true);
  });

  it("names the drawn layers for the profiling run", () => {
    expect(world.layers.terrain).toBe(world.group.children[0]);
    expect(world.layers.buildings).toBe(buildings.scene);
    expect(world.layers.trees).toEqual(world.group.children.slice(2, 4));
  });

  it("marks the ground image as sRGB", () => {
    expect(ground.colorSpace).toBe(SRGBColorSpace);
    expect(ground.anisotropy).toBe(4);
  });

  it("returns the height field, the collider and the spawn", () => {
    expect(world.heightAt(0, 0)).toBeCloseTo(14, 6);
    expect(world.collider.insideFootprint(-2.5, -2.5)).toBe(true);
    expect(world.collider.clearance(-2.5, 3, 1)).toBe(1);
    expect(world.spawn).toEqual([1, 2, 3, 0.5]);
  });

  it("returns the car spawn and the attribution of the manifest", () => {
    expect(world.carSpawn).toEqual([-1, 2, 3, 0.25]);
    expect(world.attribution).toBe(manifest.attribution);
  });

  it("builds the car grid from the same rings and trunks as the collider", () => {
    const keys = [...world.carGrid.cells.keys()].sort();
    // Footprint (-3..-2) and the trunks at x = 0, 1, 2 (z = 0) in 12 m cells.
    expect(keys).toEqual(["-1,-1", "-1,0", "0,-1", "0,0"]);
    expect(world.carGrid.cells.get("0,0")).toHaveLength(3);
    expect(world.carGrid.cells.get("-1,-1")).toHaveLength(2);
  });
});
