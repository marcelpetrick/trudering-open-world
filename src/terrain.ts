// SPDX-License-Identifier: GPL-3.0-or-later
import { Group, MathUtils, Mesh, MeshStandardMaterial, PlaneGeometry, Texture } from "three";

export interface TerrainGrid {
  width: number;
  height: number;
  step: number;
  xMin: number;
  zMin: number;
}

export function createTerrain(
  grid: TerrainGrid,
  bytes: ArrayBuffer,
  ground: Texture,
  extent: number,
) {
  const { width, height, step, xMin, zMin } = grid;
  if (bytes.byteLength !== width * height * 2) {
    throw new Error("Terrain data does not match the manifest grid.");
  }
  const data = new DataView(bytes);
  const heightAtVertex = (col: number, row: number) =>
    data.getUint16(2 * (row * width + col), true) / 100;

  function heightAt(x: number, z: number) {
    const col = MathUtils.clamp((x - xMin) / step, 0, width - 1);
    const row = MathUtils.clamp((z - zMin) / step, 0, height - 1);
    const left = Math.min(Math.floor(col), width - 2);
    const top = Math.min(Math.floor(row), height - 2);
    const u = col - left;
    const v = row - top;
    const northEast = heightAtVertex(left + 1, top);
    const southWest = heightAtVertex(left, top + 1);

    // PlaneGeometry splits each cell between its north-east and south-west corners.
    if (u + v <= 1) {
      return (1 - u - v) * heightAtVertex(left, top) + u * northEast + v * southWest;
    }
    return (
      (u + v - 1) * heightAtVertex(left + 1, top + 1) + (1 - v) * northEast + (1 - u) * southWest
    );
  }

  const mesh = new Group();
  const material = new MeshStandardMaterial({ map: ground, roughness: 1 });
  const tileSize = 100;
  for (let row = 0; row < height - 1; row += tileSize) {
    for (let col = 0; col < width - 1; col += tileSize) {
      const cols = Math.min(tileSize, width - 1 - col);
      const rows = Math.min(tileSize, height - 1 - row);
      const geometry = new PlaneGeometry(cols * step, rows * step, cols, rows);
      geometry.rotateX(-Math.PI / 2);
      const positions = geometry.getAttribute("position");
      const normals = geometry.getAttribute("normal");
      const uv = geometry.getAttribute("uv");
      for (let vertex = 0; vertex < positions.count; vertex++) {
        const c = col + (vertex % (cols + 1));
        const r = row + Math.floor(vertex / (cols + 1));
        positions.setY(vertex, heightAtVertex(c, r));

        const left = Math.max(0, c - 1);
        const right = Math.min(width - 1, c + 1);
        const north = Math.max(0, r - 1);
        const south = Math.min(height - 1, r + 1);
        const dx = (heightAtVertex(left, r) - heightAtVertex(right, r)) / ((right - left) * step);
        const dz = (heightAtVertex(c, north) - heightAtVertex(c, south)) / ((south - north) * step);
        const length = Math.hypot(dx, 1, dz);
        normals.setXYZ(vertex, dx / length, 1 / length, dz / length);

        // A regular Three.js image texture puts the first image row at v = 1.
        uv.setXY(
          vertex,
          (xMin + c * step + extent) / (2 * extent),
          (extent - (zMin + r * step)) / (2 * extent),
        );
      }
      const tile = new Mesh(geometry, material);
      tile.position.set(xMin + (col + cols / 2) * step, 0, zMin + (row + rows / 2) * step);
      tile.receiveShadow = true;
      mesh.add(tile);
    }
  }

  return { mesh, heightAt };
}
