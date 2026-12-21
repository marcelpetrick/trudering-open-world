// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Frustum,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Texture,
} from "three";
import { describe, expect, it } from "vitest";
import { parseTerrain, type TerrainGrid } from "../../src/game/terrainHeight";
import { createTerrain } from "../../src/terrain";

function field(width: number, height: number, heightOf: (col: number, row: number) => number) {
  const grid: TerrainGrid = { width, height, step: 2, xMin: -2, zMin: -2, heightUnit: 0.01 };
  const data = new DataView(new ArrayBuffer(width * height * 2));
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      data.setUint16(2 * (row * width + col), heightOf(col, row), true);
    }
  }
  return parseTerrain(grid, data.buffer);
}

function tiles(group: ReturnType<typeof createTerrain>) {
  return group.children.filter((child): child is Mesh => child instanceof Mesh);
}

const square = { xMin: -2, zMin: -2, xMax: 2, zMax: 2 };
const wideBounds = { xMin: -2, zMin: -2, xMax: 200, zMax: 0 };

describe("createTerrain", () => {
  const ground = new Texture();
  // Heights rise by 1 m per column (towards the east).
  const terrain = createTerrain(
    field(3, 3, (col) => 100 * col + 500),
    ground,
    square,
  );
  const [tile] = tiles(terrain);

  it("builds one tile with a vertex per grid point at the grid height", () => {
    expect(terrain.children).toHaveLength(1);
    const positions = tile?.geometry.getAttribute("position");
    expect(positions?.count).toBe(9);
    expect(positions?.getY(0)).toBe(5);
    expect(positions?.getY(8)).toBe(7);
    expect(tile?.position.toArray()).toEqual([0, 0, 0]);
  });

  it("drapes the ground image over the extent, north row at the top", () => {
    const uv = tile?.geometry.getAttribute("uv");
    expect([uv?.getX(0), uv?.getY(0)]).toEqual([0, 1]);
    expect([uv?.getX(8), uv?.getY(8)]).toEqual([1, 0]);
    const material = tile?.material as MeshStandardMaterial;
    expect(material.map).toBe(ground);
    expect(tile?.receiveShadow).toBe(true);
  });

  it("tilts the normals away from the uphill side", () => {
    const normals = tile?.geometry.getAttribute("normal");
    const length = Math.hypot(0.5, 1);
    expect(normals?.getX(4)).toBeCloseTo(-0.5 / length, 6);
    expect(normals?.getY(4)).toBeCloseTo(1 / length, 6);
    expect(normals?.getZ(4)).toBeCloseTo(0, 6);
  });

  it("splits a wide grid into 100-cell tiles", () => {
    const wide = createTerrain(
      field(102, 2, () => 0),
      ground,
      wideBounds,
    );
    const parts = tiles(wide);
    expect(parts).toHaveLength(2);
    expect(parts[0]?.geometry.getAttribute("position").count).toBe(101 * 2);
    expect(parts[1]?.geometry.getAttribute("position").count).toBe(2 * 2);
    expect(parts[1]?.position.x).toBe(-2 + 100.5 * 2);
  });

  it("culls a tile whose sphere overlaps the view and restores it when the camera turns", () => {
    const terrain = createTerrain(
      field(102, 2, () => 500),
      ground,
      wideBounds,
    );
    const parts = tiles(terrain);
    const camera = new PerspectiveCamera(60, 1, 0.1, 40);
    camera.position.set(0, 25, 5);
    camera.updateMatrixWorld();
    terrain.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    expect(parts[0] && frustum.intersectsObject(parts[0])).toBe(true);

    terrain.updateVisibility(camera);
    expect(parts.map((part) => part.visible)).toEqual([false, false]);

    camera.lookAt(0, 5, -1);
    terrain.updateVisibility(camera);
    expect(parts.map((part) => part.visible)).toEqual([true, false]);
  });

  it("keeps a tile touching the frustum edge", () => {
    const terrain = createTerrain(
      field(3, 3, () => 500),
      ground,
      square,
    );
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
    camera.position.set(3, 5, 10);
    terrain.updateVisibility(camera);
    expect(tiles(terrain).map((part) => part.visible)).toEqual([true]);
    camera.position.x += 0.01;
    terrain.updateVisibility(camera);
    expect(tiles(terrain).map((part) => part.visible)).toEqual([false]);
  });
});
