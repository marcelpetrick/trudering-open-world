// SPDX-License-Identifier: GPL-3.0-or-later
/** Level-of-detail distances in metres: LOD 0 below 30 m, LOD 1 below 80 m, LOD 2 below 250 m. */
export const LOD_DISTANCES = [30, 80, 250] as const;
/** Trees closer than this (horizontally) cast shadows into the static shadow map. */
export const SHADOW_DISTANCE = 160;
/** The trees are sorted into levels again after the camera has moved this far. */
export const REBIN_DISTANCE = 2;

/** The level of a tree at a distance: 0, 1, 2 (meshes) or 3 (impostor). */
export function lodLevel(distance: number): 0 | 1 | 2 | 3 {
  const [near, middle, far] = LOD_DISTANCES;
  if (distance < near) return 0;
  if (distance < middle) return 1;
  return distance < far ? 2 : 3;
}
