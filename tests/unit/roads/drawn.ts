// SPDX-License-Identifier: GPL-3.0-or-later
// Test helper: the height of the drawn road, read from the draped triangles that the
// renderer gets (src/roads/drape.ts), independent of the contact query in src/roads/height.ts.
import type { HeightField } from "../../../src/game/terrainHeight";
import { DRAPE_TOLERANCE, drapeMesh } from "../../../src/roads/drape";
import type { RoadMesh } from "../../../src/roads/format";

/** Side of the lookup cells in metres. */
const CELL = 2;

/** Returns the highest drawn road triangle at (x, z), or undefined off the road. */
export function drawnSurface(
  meshes: readonly RoadMesh[],
  field: HeightField,
  tolerance = DRAPE_TOLERANCE,
) {
  const cells = new Map<string, number[][]>();
  for (const mesh of meshes) {
    const { positions: p, indices } = drapeMesh(mesh, field, tolerance);
    for (let t = 0; t < indices.length; t += 3) {
      const triangle = [0, 1, 2].flatMap((k) => {
        const v = 3 * (indices[t + k] ?? 0);
        return [p[v] ?? 0, p[v + 1] ?? 0, p[v + 2] ?? 0];
      });
      const xs = [triangle[0] ?? 0, triangle[3] ?? 0, triangle[6] ?? 0];
      const zs = [triangle[2] ?? 0, triangle[5] ?? 0, triangle[8] ?? 0];
      for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.max(...xs) / CELL; i++) {
        for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.max(...zs) / CELL; j++) {
          const key = `${i},${j}`;
          cells.set(key, [...(cells.get(key) ?? []), triangle]);
        }
      }
    }
  }
  return (x: number, z: number): number | undefined => {
    let top: number | undefined;
    const near = cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? [];
    for (const [ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0, cx = 0, cy = 0, cz = 0] of near) {
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (det === 0) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
      const w = 1 - u - v;
      if (u < -1e-9 || v < -1e-9 || w < -1e-9) continue;
      const y = u * ay + v * by + w * cy;
      top = top === undefined ? y : Math.max(top, y);
    }
    return top;
  };
}
