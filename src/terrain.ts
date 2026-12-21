// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Box3,
  Frustum,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  type Camera,
  type Texture,
} from "three";
import { vertexHeight, type HeightField } from "./game/terrainHeight";
import type { WorldBounds } from "./game/worldArea";

/** Vertices per tile edge; tiles keep each draw call and its bounds small. */
const TILE = 100;

class Terrain extends Group {
  private readonly frustum = new Frustum();
  private readonly projection = new Matrix4();
  private readonly tiles: { mesh: Mesh; bounds: Box3 }[] = [];

  addTile(mesh: Mesh<PlaneGeometry>) {
    // Measure the tile before parenting it so its bounds are terrain-local.
    const bounds = new Box3().setFromObject(mesh);
    this.tiles.push({ mesh, bounds });
    this.add(mesh);
  }

  updateVisibility(camera: Camera): void {
    this.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    // Test the frustum in terrain-local space against each tile's full height range.
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.projection.multiply(this.matrixWorld);
    this.frustum.setFromProjectionMatrix(
      this.projection,
      camera.coordinateSystem,
      camera.reversedDepth,
    );
    for (const { mesh, bounds } of this.tiles) mesh.visible = this.frustum.intersectsBox(bounds);
  }
}

/** Terrain mesh: one tile per 100 × 100 cells, with the orthophoto spread over the bounds. */
export function createTerrain(field: HeightField, ground: Texture, bounds: WorldBounds) {
  const { width, height, step, xMin, zMin } = field.grid;
  const photoWidth = bounds.xMax - bounds.xMin;
  const photoDepth = bounds.zMax - bounds.zMin;
  const at = (col: number, row: number) => vertexHeight(field, col, row);
  const mesh = new Terrain();
  const material = new MeshStandardMaterial({ map: ground, roughness: 1 });
  for (let row = 0; row < height - 1; row += TILE) {
    for (let col = 0; col < width - 1; col += TILE) {
      const cols = Math.min(TILE, width - 1 - col);
      const rows = Math.min(TILE, height - 1 - row);
      const geometry = new PlaneGeometry(cols * step, rows * step, cols, rows);
      geometry.rotateX(-Math.PI / 2);
      const positions = geometry.getAttribute("position");
      const normals = geometry.getAttribute("normal");
      const uv = geometry.getAttribute("uv");
      for (let vertex = 0; vertex < positions.count; vertex++) {
        const c = col + (vertex % (cols + 1));
        const r = row + Math.floor(vertex / (cols + 1));
        positions.setY(vertex, at(c, r));

        const left = Math.max(0, c - 1);
        const right = Math.min(width - 1, c + 1);
        const north = Math.max(0, r - 1);
        const south = Math.min(height - 1, r + 1);
        const dx = (at(left, r) - at(right, r)) / ((right - left) * step);
        const dz = (at(c, north) - at(c, south)) / ((south - north) * step);
        const length = Math.hypot(dx, 1, dz);
        normals.setXYZ(vertex, dx / length, 1 / length, dz / length);

        // A regular Three.js image texture puts the first image row at v = 1.
        uv.setXY(
          vertex,
          (xMin + c * step - bounds.xMin) / photoWidth,
          (bounds.zMax - (zMin + r * step)) / photoDepth,
        );
      }
      const tile = new Mesh(geometry, material);
      tile.position.set(xMin + (col + cols / 2) * step, 0, zMin + (row + rows / 2) * step);
      tile.receiveShadow = true;
      mesh.addTile(tile);
    }
  }
  return mesh;
}
