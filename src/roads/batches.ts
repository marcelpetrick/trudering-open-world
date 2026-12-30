// SPDX-License-Identifier: GPL-3.0-or-later
import type { Group, Material } from "three";
import type { HeightField } from "../game/terrainHeight";
import type { MeshCell } from "../look/cells";
import type { Place } from "../look/eyes";
import { standStill } from "../look/standStill";
import type { RoadMaterial } from "./format";
import { ROAD_FADE } from "./materials";
import { createSurface, streetRoom, type SurfaceOptions } from "./surface";

export interface RoadBatch {
  material: RoadMaterial;
  index: Uint16Array | Uint32Array;
  /** The squares by which the index is sorted. */
  cells: MeshCell[];
  positions: Float32Array;
  normals: Float32Array;
  uv: Float32Array;
  across: Float32Array | undefined;
}

export type RoadViewRequest =
  /**
   * The roads, for all places that follow. With `whole` the reply has all of the file as one tile.
   * With `worn` the streets have gutters (REQ-079).
   */
  | { bytes: ArrayBuffer; field: HeightField; whole?: true; worn?: boolean }
  /** The place of the view, and those of the `others` (REQ-104). */
  | { x: number; z: number; others?: readonly Place[] };
/** The batches of one tile of the road file. */
export interface RoadTile {
  key: string;
  batches: RoadBatch[];
}

/** The tiles that come and go with a step of the camera; null when nothing changes. */
export type RoadViewReply = { add: RoadTile[]; drop: string[] } | null;

/**
 * Puts the tiles of the worker into the group: one mesh per material, so at most six draw calls. A
 * tile that stays keeps its place on the graphics card, so a step of the camera uploads only the
 * tiles that are new (REQ-073). `options` are for a surface that is no street.
 */
export function createRoadMount(
  group: Group,
  materials: Record<RoadMaterial, Material>,
  options?: SurfaceOptions,
) {
  const surfaces = new Map<RoadMaterial, ReturnType<typeof createSurface>>();
  const surfaceOf = (name: RoadMaterial) => {
    const known = surfaces.get(name);
    if (known) return known;
    const surface = createSurface(
      name,
      materials[name],
      options ?? { reach: ROAD_FADE.end, room: streetRoom(name) },
    );
    surfaces.set(name, surface);
    group.add(surface.mesh);
    standStill(surface.mesh);
    return surface;
  };
  return ({ add, drop }: NonNullable<RoadViewReply>) => {
    for (const key of drop) for (const surface of surfaces.values()) surface.drop(key);
    for (const { key, batches } of add) {
      for (const batch of batches) surfaceOf(batch.material).add(key, batch);
    }
    for (const surface of surfaces.values()) surface.show();
  };
}
