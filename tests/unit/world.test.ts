// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  OrthographicCamera,
  PlaneGeometry,
  SRGBColorSpace,
  Texture,
  Vector3,
  type Box3,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid } from "../../src/car/collision";
import { newCarSession, stepCarSession } from "../../src/car/session";
import { parseTerrain } from "../../src/game/terrainHeight";
import { parseTrees } from "../../src/game/trees";
import { limitWalker, spawnWalker, stepWalker } from "../../src/game/walker";
import { repackTrees } from "../../src/look/format2";
import { parseRoads } from "../../src/roads/format";
import { createRoadQueries } from "../../src/roads/height";
import type { LookAssets } from "../../src/look/world";
import { buildWorld, type Manifest } from "../../src/world";
import slice from "../../web/public/world/turnerschule/manifest.json";
import { farTrees } from "./trees/farPicture";
import { worldFile, worldTerrain } from "./worldFile";

const manifest: Manifest = {
  radius: 3,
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

const bounds = { xMin: -8, zMin: -4, xMax: 4, zMax: 6 };
const rectangle: Manifest = {
  ...manifest,
  bounds,
  area: {
    circles: [
      [0, 0, 3],
      [-4, 2, 3],
    ],
  },
  terrain: { width: 7, height: 6, step: 2, xMin: -8, zMin: -4, heightUnit: 0.01 },
};

function rectangularAssets() {
  const data = new DataView(new ArrayBuffer(7 * 6 * 2));
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 7; col++) {
      data.setUint16(2 * (row * 7 + col), 100 * (10 + col + 2 * row), true);
    }
  }
  return {
    terrain: data.buffer,
    ground: new Texture(),
    buildings: new Group(),
    trees: new ArrayBuffer(0),
    collision: new ArrayBuffer(4),
  };
}

describe("manifest area (REQ-049)", () => {
  it("uses the extent and the original circle for an older manifest", () => {
    const world = buildWorld(manifest, { ...rectangularAssets(), terrain: terrainBytes() });
    expect(world.area.bounds).toEqual({ xMin: -4, zMin: -4, xMax: 4, zMax: 4 });
    expect(world.area.contains(0, -3)).toBe(true);
    expect(world.area.contains(3, -1)).toBe(false);
  });

  it("uses both circles and the explicit bounds", () => {
    const { area } = buildWorld(rectangle, rectangularAssets());
    expect(area.bounds).toEqual(bounds);
    expect(area.contains(0, -3)).toBe(true);
    expect(area.contains(-7, 2)).toBe(true);
    expect(area.contains(-2, 1)).toBe(true);
    expect(area.contains(-6, -2)).toBe(false);
    expect(area.contains(-9, 2)).toBe(false);
    expect(area.contains(5, 0)).toBe(false);
    expect(area.contains(0, -5)).toBe(false);
    expect(area.contains(-4, 7)).toBe(false);
  });

  it("keeps the fly target within the circles plus a margin and inside the bounds", () => {
    const { area } = buildWorld(rectangle, rectangularAssets());
    // Margin 2: the circles reach 5 from their centres.
    expect(area.clampFlyTarget(3, 4, 2)).toEqual({ x: 3, z: 4 });
    expect(area.clampFlyTarget(6, 8, 2)).toEqual({ x: 3, z: 4 });
    expect(area.clampFlyTarget(-10, 10, 2)).toEqual({ x: -7, z: 6 });
    expect(area.clampFlyTarget(4.5, 0, 2)).toEqual({ x: 4, z: 0 });
    expect(area.clampFlyTarget(-9, 2, 2)).toEqual({ x: -8, z: 2 });
    expect(area.clampFlyTarget(-10, 10, 0)).toEqual({ x: -5.8, z: 4.4 });
  });

  it("samples, textures and culls the rectangular format 1 terrain", () => {
    const world = buildWorld(rectangle, rectangularAssets());
    expect(world.heightAt(-7, -3)).toBe(11.5);
    expect(world.heightAt(4, 6)).toBe(26);
    const tile = world.layers.terrain.children[0] as Mesh;
    expect(tile.position.toArray()).toEqual([-2, 0, 1]);
    const vertices = tile.geometry.getAttribute("position");
    const uv = tile.geometry.getAttribute("uv");
    expect(vertices.count).toBe(42);
    expect([vertices.getX(41), vertices.getY(41), vertices.getZ(41)]).toEqual([6, 26, 5]);
    expect([uv.getX(0), uv.getY(0), uv.getX(41), uv.getY(41)]).toEqual([0, 1, 1, 0]);

    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
    camera.position.set(-7, 30, 2);
    camera.lookAt(-7, 0, 2);
    world.layers.terrain.updateVisibility?.(camera);
    expect(tile.visible).toBe(true);
    camera.position.x = -10;
    world.layers.terrain.updateVisibility?.(camera);
    expect(tile.visible).toBe(false);
  });

  it("walks in the second circle and stops at its edge even after collision resolution", () => {
    const { area, heightAt } = buildWorld(rectangle, rectangularAssets());
    const clear = vi.fn((_prevX: number, _prevZ: number, x: number, z: number) => ({ x, z }));
    const walk = { resolve: limitWalker(clear, area.contains), heightAt };
    const input = { forward: 1, strafe: 0, run: false };
    const start = spawnWalker(-7, 2, 0, walk);
    const inward = stepWalker(start, input, Math.PI / 2, walk);
    expect(inward.x).toBe(-7 + (1.4 * (10 / 60)) / 60);
    const outward = stepWalker(start, input, -Math.PI / 2, walk);
    expect([outward.x, outward.z, outward.speed]).toEqual([-7, 2, 0]);
    expect(clear).toHaveBeenCalledTimes(1);
    clear.mockReturnValueOnce({ x: -7.01, z: 2 });
    expect(stepWalker(start, input, Math.PI / 2, walk).x).toBe(-7);
  });

  it("drives in the second circle and stops at its edge without a crash", () => {
    const contains = (x: number, z: number) => Math.hypot(x + 4, z - 2) <= 3;
    const grid = createCarCollisionGrid([], []);
    const spawn = { x: -7, z: 2, heading: -Math.PI / 2 };
    const input = { throttle: 1, steer: 0, brake: false, handbrake: false };
    const ready = newCarSession(spawn);
    const stopped = stepCarSession({ ...ready, car: { ...ready.car, speed: 5 } }, input, grid, {
      spawn,
      contains,
    });
    expect(stopped.session.car).toMatchObject({ ...spawn, speed: 0 });
    expect(stopped.session.damage.health).toBe(100);
    expect(stopped.events).toEqual([]);
    const reversed = stepCarSession(ready, { ...input, throttle: -1 }, grid, { spawn });
    expect(
      stepCarSession(ready, { ...input, throttle: -1 }, grid, {
        spawn,
        contains,
      }),
    ).toEqual(reversed);
  });
});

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

  const trees = world.group.children.filter(
    (child) => child instanceof InstancedMesh || child.name === "impostors",
  );

  it("adds terrain, buildings, the tree meshes and then the building shadow cells", () => {
    expect(world.group.children[1]).toBe(buildings.scene);
    expect(world.group.children.slice(2, 2 + trees.length)).toEqual(trees);
    // REQ-076: one mesh for all wounds in the bark comes after the trees.
    expect(world.group.children[2 + trees.length]?.name).toBe("tree wounds");
    expect(world.group.children).toHaveLength(2 + trees.length + 1 + 4);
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
    const impostors = farTrees(trees.find((mesh) => mesh.name === "impostors") as Mesh);
    expect(impostors).toHaveLength(3);
    const matrix = new Matrix4().fromArray(impostors[2]?.matrix as number[]);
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
    const cells = world.group.children.slice(-4) as (Object3D & Pick<Mesh, "geometry">)[];
    expect(cells).toHaveLength(4);
    const vertices = cells.map((cell) => cell.geometry.getAttribute("position").count);
    expect(vertices.reduce((sum, count) => sum + count, 0)).toBe(72);
    expect(cells.every((cell) => cell.castShadow && cell.layers.mask === 4)).toBe(true);
    // REQ-057: the airplane collides with the same triangles.
    expect(world.solids.houses).toEqual(cells.map(({ geometry }) => geometry));
    expect(world.solids.houses.every(({ boundingSphere }) => boundingSphere !== null)).toBe(true);
  });

  it("hands every drawn tree to the airplane (REQ-057)", () => {
    expect(world.solids.plants.slice(0, 3).map(({ x, z, height }) => [x, z, height])).toEqual([
      [0, 0, 12],
      [1, 0, 12],
      [2, 0, 12],
    ]);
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

  it("has no look streaming for format 1 data", () => {
    expect(world.look).toBeUndefined();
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
    return farTrees(world.group.getObjectByName("impostors") as Mesh).length;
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

// Builds the whole real slice (all surveyed trees off the road, REQ-037, and the bushes): slow on a loaded machine.
it("places every surveyed tree and draws distinct trees and bushes around the start", () => {
  const terrain = worldTerrain(slice.terrain);
  // World format 2 keeps the species of each tree in its own file.
  const trees = repackTrees(worldFile(slice.files.trees), worldFile(slice.files.treeClasses));
  const field = parseTerrain(slice.terrain, terrain);
  const road = createRoadQueries(parseRoads(worldFile(slice.files.roads)).meshes, field);
  const realSlice = slice as unknown as Manifest;
  const { group, updateTreeLod, heightAt } = buildWorld(
    realSlice,
    {
      trees,
      terrain,
      collision: worldFile(slice.files.collision),
      ground: new Texture(),
      buildings: new Group(),
    },
    { isVerge: (x, z) => road.surfaceAt(x, z) === "other" },
  );
  const records = parseTrees(trees);
  expect(records).toHaveLength(slice.counts.trees);
  // The three circles: the Turnerschule, the Markgrafenschule and the Feldbergschule (REQ-069).
  expect(records).toHaveLength(31_102);
  updateTreeLod(new Vector3(0, 2000, 0));
  const impostors = farTrees(group.getObjectByName("impostors") as Mesh);
  expect(impostors.length).toBeGreaterThan(records.length);
  const places = new Map(impostors.map((tree) => [tree.number, tree]));
  expect(places.size).toBe(impostors.length);
  const colours = new Set<string>();
  for (const [i, { x, z, height }] of records.entries()) {
    const tree = places.get(i);
    const matrix = new Matrix4().fromArray(tree?.matrix as number[]);
    expect(matrix.elements.slice(12, 15)).toEqual([x, heightAt(x, z), z].map(Math.fround));
    expect(new Vector3().setFromMatrixScale(matrix).y).toBeCloseTo(height, 4);
    colours.add(tree?.tint.join(",") as string);
  }
  expect(colours.size).toBe(records.length);
  const [x, y, z] = realSlice.spawn.player;
  updateTreeLod(new Vector3(x, y, z));
  const visible = group.children
    .filter((child) => child instanceof InstancedMesh && child.name.endsWith("lod0") && child.count)
    .map(({ name }) => name);
  expect(visible).toEqual([
    "oak lod0",
    "lime lod0",
    "birch lod0",
    "bush lod0",
    "maple lod0",
    "chestnut lod0",
  ]);
}, 30_000);
/** The corners that one picture of the mesh draws (src/look/ranges.ts). */
function drawnCorners(mesh: Mesh, camera: PerspectiveCamera): number {
  mesh.onBeforeRender(
    ...([undefined, undefined, camera] as unknown as Parameters<Mesh["onBeforeRender"]>),
  );
  const { _multiDrawCounts: counts, _multiDrawCount: parts } = mesh as unknown as {
    _multiDrawCounts: Int32Array;
    _multiDrawCount: number;
  };
  return counts.slice(0, parts).reduce((sum, count) => sum + count, 0);
}

describe("buildWorld with the format 2 look assets", () => {
  const scene = new Group();
  const walls = new Mesh(new BoxGeometry(1, 4, 1), new MeshStandardMaterial({ name: "Walls" }));
  const count = walls.geometry.getAttribute("position").count;
  walls.geometry.setAttribute("color", new Float32BufferAttribute(new Float32Array(count * 4), 4));
  scene.add(walls);
  const look: LookAssets = {
    quality: "high",
    rects: [],
    loadSurface: () => Promise.reject(new Error("no house textures here")),
    groundDetail: {
      mask: new Texture(),
      asphalt: new Texture(),
      grass: new Texture(),
      forestFloor: new Texture(),
    },
    loadTile: () => Promise.resolve(new Texture()),
  };
  const world = buildWorld(manifest, {
    terrain: terrainBytes(),
    ground: new Texture(),
    buildings: scene,
    trees: treeBytes([]),
    collision: collisionBytes(),
    look,
  });

  const shaderFor = ({ material }: Mesh) => {
    const shader = {
      uniforms: {},
      vertexShader:
        "#include <common>\n#include <batching_pars_vertex>\n#include <batching_vertex>\n#include <begin_vertex>",
      fragmentShader: "#include <common>\n#include <map_fragment>",
    } as WebGLProgramParametersWithUniforms;
    (material as MeshStandardMaterial).onBeforeCompile(shader, {} as never);
    return shader;
  };

  it("uses the look ground patches and facade materials, and returns the tile streaming", () => {
    const [ground] = world.group.children;
    expect(ground?.children.map((child) => child.type)).toEqual(["Mesh"]);
    expect(walls.geometry.hasAttribute("lookFacadeLayout")).toBe(true);
    expect(walls.material.vertexColors).toBe(true);
    expect(typeof world.look?.update).toBe("function");
    expect(() => world.look?.update(0, 0)).not.toThrow();
  });

  it("draws the parapets near the camera only, from the same update (REQ-001)", () => {
    const scene = new Group();
    const wall = new Mesh(new BoxGeometry(1, 4, 1), new MeshStandardMaterial({ name: "Walls" }));
    // Two of the twelve triangles belong to a parapet.
    const numbers = Array.from({ length: 24 }, (_, vertex) => (vertex < 4 ? -1 : 0));
    wall.geometry.setAttribute("_wall", new Float32BufferAttribute(numbers, 1));
    scene.add(wall);
    const world = buildWorld(manifest, {
      ...rectangularAssets(),
      terrain: terrainBytes(),
      buildings: scene,
      look,
    });
    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(0, 0, 20);
    camera.updateMatrixWorld();
    world.look?.update(0, 0);
    expect(drawnCorners(wall, camera)).toBe(36);
    world.look?.update(5000, 0);
    expect(drawnCorners(wall, camera)).toBe(30);
  });

  it("pulls a plinth down to the drawn terrain below it (REQ-059, A-60)", () => {
    const scene = new Group();
    const band = new PlaneGeometry(2, 0.7).translate(0, 14.05, -2);
    const plinth = new Mesh(band, new MeshStandardMaterial({ name: "Plinths" }));
    scene.add(plinth);
    buildWorld(manifest, {
      ...rectangularAssets(),
      terrain: terrainBytes(),
      buildings: scene,
      look,
    });
    plinth.geometry.computeBoundingBox();
    const { min, max } = plinth.geometry.boundingBox as Box3;
    // The terrain rises from 10 m at z -4 to 18 m at z 4, so it lies at 12 m here.
    expect(min.y).toBeCloseTo(11.95, 4);
    expect(max.y).toBeCloseTo(14.4, 4);
  });

  it("maps the format 2 overview and land-class mask onto the rectangle (REQ-049)", async () => {
    const assets = rectangularAssets();
    const world = buildWorld(rectangle, {
      ...assets,
      look: { ...look, rects: [{ file: "tile.webp", i: 0, j: 0, x0: -4, z0: -4, size: 8 }] },
    });
    const patch = world.layers.terrain.children[0] as Mesh;
    // The patch follows the tile, which begins 4 m inside the terrain.
    expect(patch.position.toArray()).toEqual([0, 0, 1]);
    const overview = shaderFor(patch);
    expect(overview.uniforms.lookOrthoRect?.value).toEqual({ x: -8, y: -4, z: 12, w: 10 });
    expect(overview.uniforms.lookMaskRect?.value).toEqual({ x: -8, y: -4, z: 12, w: 10 });
    expect(overview.fragmentShader).toContain("(lookPlace.y - lookOrthoRect.y) / lookOrthoRect.w");
    world.look?.update(-2, 1);
    // 5 x 6 points of the full level, then those of the three coarser ones.
    expect(patch.geometry.getAttribute("position").count).toBeGreaterThan(30);
    await world.look?.settled();
    const streamed = shaderFor(patch);
    expect(streamed.uniforms.lookOrthoRect?.value).toEqual({ x: -4, y: -4, z: 8, w: 8 });
    expect(streamed.uniforms.lookMaskRect?.value).toEqual({ x: -8, y: -4, z: 12, w: 10 });
  });

  it("puts the pattern of the ground on the graphics card before the first picture (REQ-073)", () => {
    const { lookOverview, lookPattern } = shaderFor(
      world.layers.terrain.children[0] as Mesh,
    ).uniforms;
    const pictures = world.look?.pictures ?? [];
    // The map takes the first one, the photo of the ground.
    expect(pictures[0]).toBe(lookOverview?.value);
    expect(pictures).toHaveLength(6);
    expect(pictures).toContain(lookPattern?.value);
    const low = buildWorld(manifest, {
      terrain: terrainBytes(),
      ground: new Texture(),
      buildings: new Group(),
      trees: treeBytes([]),
      collision: collisionBytes(),
      look: { ...look, quality: "low", groundDetail: undefined },
    });
    expect(low.look?.pictures).toHaveLength(1);
  });

  it("adds the CC0 texture credits to the sources (REQ-009)", () => {
    expect(world.attribution.map(({ what }) => what)).toEqual([
      "DGM1 terrain",
      "Beige Wall 001",
      "Beige Wall 002",
      "Red Bricks 04",
      "Factory Brick",
      "Brown Planks 05",
      "Plaster Grey 04",
      "Grey Roof 01",
      "Asphalt 02",
      "Leafy Grass",
      "Forest Floor",
    ]);
  });

  it("streams a ground tile near the camera onto the patch below it", async () => {
    const tile = new Texture();
    const streaming = buildWorld(manifest, {
      terrain: terrainBytes(),
      ground: new Texture(),
      buildings: new Group(),
      trees: treeBytes([]),
      collision: collisionBytes(),
      look: {
        ...look,
        rects: [{ file: "ground/0_0.webp", i: 0, j: 0, x0: -4, z0: -4, size: 8 }],
        loadTile: () => Promise.resolve(tile),
      },
    });
    streaming.look?.update(0, 0);
    await vi.waitFor(() => {
      streaming.look?.update(0, 0);
      expect(streaming.look?.loaded()).toEqual(["ground/0_0.webp"]);
    });
    const patch = streaming.group.children[0]?.children[0] as Mesh;
    expect((patch.material as MeshStandardMaterial).map).toBe(tile);
  });

  it("uses simpler ground materials and switches terrain detail closer on low", () => {
    const low = buildWorld(manifest, {
      terrain: terrainBytes(),
      ground: new Texture(),
      buildings: new Group(),
      trees: treeBytes([]),
      collision: collisionBytes(),
      look: { ...look, quality: "low", groundDetail: undefined },
    });
    const patchOf = ({ layers }: typeof low) => layers.terrain.children[0] as Mesh;
    const { material } = patchOf(low);
    expect((material as MeshStandardMaterial).customProgramCacheKey()).toBe("look-ground");
    // 140 m from this ground of one cell, high draws its two triangles; low draws the next
    // level, which has four here.
    const camera = new PerspectiveCamera(60, 1, 0.1, 1000);
    camera.position.set(0, 10, 144);
    camera.updateMatrixWorld();
    const corners = [low, world].map((built) => drawnCorners(patchOf(built), camera));
    expect(corners).toEqual([12, 6]);
  });
});
