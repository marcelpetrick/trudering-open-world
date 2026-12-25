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
        (mesh.material === "asphalt" && (mesh.across?.[2 * (indices[t] as number) + 1] ?? 0) > 0)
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
  const at = (index: number) => triangles[index] as number;
  function top(x: number, z: number) {
    let best: { lift: number; surface: RoadSurface } | undefined;
    for (const id of buckets.get(key(Math.floor(x / BUCKET), Math.floor(z / BUCKET))) ?? []) {
      const o = id * 9;
      const az = at(o + 1);
      const cx = at(o + 6);
      const cz = at(o + 7);
      const axCx = at(o) - cx;
      const azCz = az - cz;
      const cxBx = cx - at(o + 3);
      const bzCz = at(o + 4) - cz;
      const dx = x - cx;
      const dz = z - cz;
      const det = bzCz * axCx + cxBx * azCz;
      const u = (bzCz * dx + cxBx * dz) / det;
      const v = ((cz - az) * dx + axCx * dz) / det;
      const w = 1 - u - v;
      if (u >= -1e-9 && v >= -1e-9 && w >= -1e-9) {
        const lift = u * at(o + 2) + v * at(o + 5) + w * at(o + 8);
        const surface = surfaces[id] as RoadSurface;
        if (!best || lift > best.lift) best = { lift, surface };
      }
    }
    return best;
  }
  return {
    heightAt: (x: number, z: number) => {
      const match = top(x, z);
      return match && terrainTriangleHeight(ground, x, z) + match.lift;
    },
    /** Classifies a world point without changing the index or consulting the camera. */
    surfaceAt: (x: number, z: number): RoadSurface => {
      return top(x, z)?.surface ?? "other";
    },
    /** REQ-081: the drawn surface; "other" is a grass verge, and undefined the bare terrain. */
    coverAt: (x: number, z: number): RoadSurface | undefined => top(x, z)?.surface,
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
