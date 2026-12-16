// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import {
  BoxGeometry,
  Color,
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
import { describe, expect, it, vi } from "vitest";
import { parseTerrain } from "../../src/game/terrainHeight";
import { parseTrees } from "../../src/game/trees";
import { parseRoads } from "../../src/roads/format";
import { createRoadQueries } from "../../src/roads/height";
import { buildWorld, type Manifest } from "../../src/world";
import slice from "../../web/public/world/turnerschule/manifest.json";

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

function collisionBytes(x0 = -3, z0 = -3) {
  const data = new DataView(new ArrayBuffer(4 + 2 + 4 * 8));
  data.setUint32(0, 1, true);
  data.setUint16(4, 4, true);
  [
    [x0, z0],
    [x0 + 1, z0],
    [x0 + 1, z0 + 1],
    [x0, z0 + 1],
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

  const trees = world.group.children.filter((child) => child instanceof InstancedMesh);

  it("adds terrain, buildings, the tree meshes and then the building shadow cells", () => {
    expect(world.group.children[1]).toBe(buildings.scene);
    expect(world.group.children.slice(2, 2 + trees.length)).toEqual(trees);
    expect(world.group.children).toHaveLength(2 + trees.length + 4);
    expect(trees.map((mesh) => mesh.name)).toContain("impostors");
    // Visible levels receive shadows; far-level stand-ins cast them (static shadow map).
    const casters = trees.filter((mesh) => mesh.name.endsWith("shadow"));
    expect(casters.length).toBeGreaterThan(0);
    expect(casters.every((mesh) => mesh.castShadow && mesh.layers.mask === 4)).toBe(true);
    const levels = trees.filter((mesh) => mesh.name.includes(" lod"));
    expect(levels.every((mesh) => !mesh.castShadow && mesh.receiveShadow)).toBe(true);
  });

  it("stands each tree on the terrain, scaled to its height", () => {
    // From 2 km away, all three trees are impostors, in the order of the tree file.
    world.updateTreeLod(new Vector3(0, 0, 2000));
    const impostors = trees.find((mesh) => mesh.name === "impostors") as InstancedMesh;
    expect(impostors.count).toBe(3);
    const matrix = new Matrix4();
    impostors.getMatrixAt(2, matrix);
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
    const cells = world.group.children.slice(-4) as Mesh[];
    expect(cells).toHaveLength(4);
    const vertices = cells.map((cell) => cell.geometry.getAttribute("position").count);
    expect(vertices.reduce((sum, count) => sum + count, 0)).toBe(72);
    expect(cells.every((cell) => cell.castShadow && cell.layers.mask === 4)).toBe(true);
  });

  it("names the drawn layers for the profiling run", () => {
    expect(world.layers.terrain).toBe(world.group.children[0]);
    expect(world.layers.buildings).toBe(buildings.scene);
    // The forest meshes (LOD levels and impostors) follow the terrain and the buildings.
    const trees = world.layers.trees;
    expect(trees.length).toBeGreaterThan(0);
    expect(trees).toEqual(world.group.children.slice(2, 2 + trees.length));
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

it("keeps procedural bushes away from buildings, pavement and the end of the terrain", () => {
  const trees = treeBytes([1]);
  new DataView(trees).setInt16(0, 40, true);
  const count = (collision: ArrayBuffer, extent: number, isVerge?: (x: number) => boolean) => {
    const world = buildWorld(
      { ...manifest, extent },
      { trees, terrain: terrainBytes(), collision, ground: new Texture(), buildings: new Group() },
      isVerge ? { isVerge } : {},
    );
    world.updateTreeLod(new Vector3(0, 0, 2000));
    const impostors = world.group.getObjectByName("impostors") as InstancedMesh;
    return impostors.count;
  };
  const clear = vi.fn((x: number) => x < 10);
  expect(count(collisionBytes(), 20)).toBe(2);
  expect(count(collisionBytes(), 20, clear)).toBe(1);
  expect(clear.mock.calls.map(([x]) => x)).toEqual([
    8.987505308314471, 7.829935441349412, 10.14507517527953,
  ]);
  expect(count(collisionBytes(8.5, -0.5), 20)).toBe(1);
  expect(count(collisionBytes(9.5, -0.5), 20)).toBe(1);
  expect(count(collisionBytes(), 9)).toBe(1);
});

// Builds the whole real slice (12,062 trees and the bushes): slow on a loaded machine.
it("places every surveyed tree and draws distinct trees and bushes around the start", () => {
  function bytes(file: string) {
    const data = readFileSync(
      new URL(`../../web/public/world/turnerschule/${file}`, import.meta.url),
    );
    return Uint8Array.from(data).buffer;
  }
  const terrain = bytes(slice.files.terrain);
  const trees = bytes(slice.files.trees);
  const field = parseTerrain(slice.terrain, terrain);
  const road = createRoadQueries(parseRoads(bytes(slice.files.roads)).meshes, field);
  const realSlice = slice as unknown as Manifest;
  const { group, updateTreeLod, heightAt } = buildWorld(
    realSlice,
    {
      trees,
      terrain,
      collision: bytes(slice.files.collision),
      ground: new Texture(),
      buildings: new Group(),
    },
    { isVerge: (x, z) => road.surfaceAt(x, z) === "other" },
  );
  const records = parseTrees(trees);
  expect(records).toHaveLength(12_062);
  updateTreeLod(new Vector3(0, 2000, 0));
  const impostors = group.getObjectByName("impostors") as InstancedMesh;
  expect(impostors.count).toBeGreaterThan(records.length);
  const matrix = new Matrix4();
  const tint = new Color();
  const colours = new Set<string>();
  for (const [i, { x, z, height }] of records.entries()) {
    impostors.getMatrixAt(i, matrix);
    expect(matrix.elements.slice(12, 15)).toEqual([x, heightAt(x, z), z].map(Math.fround));
    expect(new Vector3().setFromMatrixScale(matrix).y).toBeCloseTo(height, 4);
    impostors.getColorAt(i, tint);
    colours.add(tint.toArray().join(","));
  }
  expect(colours.size).toBe(12_062);
  const [x, y, z] = realSlice.spawn.player;
  updateTreeLod(new Vector3(x, y, z));
  const visible = group.children
    .filter((child) => child instanceof InstancedMesh && child.name.endsWith("lod0") && child.count)
    .map(({ name }) => name);
  expect(visible).toEqual(["beech lod0", "oak lod0", "lime lod0", "bush lod0"]);
}, 30_000);
