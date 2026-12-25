// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The profiling run draws the same view with one layer changed at a time and compares
 * the submitted work with the full frame.
 */
import type { BufferGeometry, Object3D } from "three";

export interface FrameCost {
  calls: number;
  triangles: number;
}

/** Applies a change to the scene and returns the function that undoes it. */
export type Variant = () => () => void;

/** The full frame ("all") and each variant, in the order given. */
export function measureVariants(
  variants: Readonly<Record<string, Variant>>,
  frame: () => FrameCost,
): ({ name: string } & FrameCost)[] {
  const results = [{ name: "all", ...frame() }];
  for (const [name, apply] of Object.entries(variants)) {
    const restore = apply();
    try {
      results.push({ name, ...frame() });
    } finally {
      restore();
    }
  }
  return results;
}

function triangles(geometry: BufferGeometry): number {
  const index = geometry.getIndex();
  return Math.floor((index ? index.count : geometry.getAttribute("position").count) / 3);
}

/**
 * Gives the name of the group that a part of the scene belongs to. The meshes that only cast the
 * shadows of the houses (layer `shadowLayer`) hang beside them.
 */
export function layerNames(
  groups: Readonly<Record<string, readonly Object3D[]>>,
  shadowLayer: number,
) {
  const names = new Map(
    Object.entries(groups).flatMap(([name, roots]) => roots.map((root) => [root, name] as const)),
  );
  return (part: Object3D): string => {
    for (let at: Object3D | null = part; at; at = at.parent) {
      const name = names.get(at);
      if (name !== undefined) return name;
    }
    return part.layers.mask === 1 << shadowLayer ? "buildings" : "other";
  };
}

/** Visible meshes under the roots and their triangles; an instanced mesh counts each instance. */
export function inventory(roots: readonly Object3D[]): { meshes: number; triangles: number } {
  let meshes = 0;
  let total = 0;
  for (const root of roots) {
    root.traverseVisible((part) => {
      // Every three.js mesh has a count: 1, or the drawn instances of an InstancedMesh.
      const mesh = part as Object3D & { isMesh?: boolean; geometry: BufferGeometry; count: number };
      if (!mesh.isMesh) return;
      meshes += 1;
      total += triangles(mesh.geometry) * mesh.count;
    });
  }
  return { meshes, triangles: total };
}
