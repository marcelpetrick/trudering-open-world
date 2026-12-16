// SPDX-License-Identifier: GPL-3.0-or-later
import type { HeightField } from "../game/terrainHeight";
import { terrainTriangleHeight } from "./drape";
import type { RoadMesh } from "./format";

/** Height of the road surface (or its lift above the terrain) at (x, z), or undefined off the road. */
export type RoadHeight = (x: number, z: number) => number | undefined;

/** Side of the lookup buckets in metres. */
const BUCKET = 4;
const key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

export type RoadSurface = "carriageway" | "sidewalk" | "other";

/** Indexes the rendered surfaces. At overlaps and shared edges the highest surface wins. */
export function createRoadQueries(meshes: readonly RoadMesh[], ground: HeightField) {
  const triangles: number[] = [];
  const surfaces: RoadSurface[] = [];
  const buckets = new Map<number, number[]>();
  for (const mesh of meshes) {
    const { positions: p, lifts, indices } = mesh;
    for (let t = 0; t < indices.length; t += 3) {
      const id = triangles.length / 9;
      const surface =
        mesh.material === "paint" ||
        (mesh.material === "asphalt" && (mesh.across?.[2 * (indices[t] ?? 0) + 1] ?? 0) > 0)
          ? "carriageway"
          : mesh.material === "grass"
            ? "other"
            : "sidewalk";
      surfaces.push(surface);
      const xs: number[] = [];
      const zs: number[] = [];
      for (let k = 0; k < 3; k++) {
        const v = indices[t + k] ?? 0;
        const x = p[2 * v] ?? 0;
        const z = p[2 * v + 1] ?? 0;
        triangles.push(x, z, lifts[v] ?? 0);
        xs.push(x);
        zs.push(z);
      }
      const [i0, i1] = [Math.min(...xs), Math.max(...xs)].map((x) => Math.floor(x / BUCKET)) as [
        number,
        number,
      ];
      const [j0, j1] = [Math.min(...zs), Math.max(...zs)].map((z) => Math.floor(z / BUCKET)) as [
        number,
        number,
      ];
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const list = buckets.get(key(i, j));
          if (list) list.push(id);
          else buckets.set(key(i, j), [id]);
        }
      }
    }
  }
  const at = (index: number) => triangles[index] ?? 0;
  function top(x: number, z: number) {
    let best: { lift: number; surface: RoadSurface } | undefined;
    for (const id of buckets.get(key(Math.floor(x / BUCKET), Math.floor(z / BUCKET))) ?? []) {
      const o = id * 9;
      const [ax, az, al, bx, bz, bl, cx, cz, cl] = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
        at(o + n),
      ) as [number, number, number, number, number, number, number, number, number];
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
      const w = 1 - u - v;
      if (u >= -1e-9 && v >= -1e-9 && w >= -1e-9) {
        const lift = u * al + v * bl + w * cl;
        const surface = surfaces[id] ?? "other";
        if (!best || lift > best.lift) best = { lift, surface };
      }
    }
    return best;
  }
  return {
    heightAt(x: number, z: number) {
      const match = top(x, z);
      return match && terrainTriangleHeight(ground, x, z) + match.lift;
    },
    /** Classifies a world point without changing the index or consulting the camera. */
    surfaceAt(x: number, z: number): RoadSurface {
      return top(x, z)?.surface ?? "other";
    },
  };
}

/**
 * Ground for walking and driving: the road surface where there is one, else the drawn
 * terrain triangle, so the feet and wheels touch what is drawn on and off the road.
 */
export function surfaceHeight(
  roadAt: RoadHeight,
  field: HeightField,
): (x: number, z: number) => number {
  return (x, z) => roadAt(x, z) ?? terrainTriangleHeight(field, x, z);
}
