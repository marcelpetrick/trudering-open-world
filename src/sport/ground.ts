// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-069: the pitches, the running track and their lines at the Feldbergschule. The file has the
 * format of roads.bin, so the same code lays it on the ground. It loads when the player comes near;
 * farther away the aerial photo shows the pitches.
 */
import { Group } from "three";
import type { HeightField } from "../game/terrainHeight";
import { mountRoadBatches } from "../roads/batches";
import { parseRoads } from "../roads/format";
import { createRoadMaterials } from "../roads/materials";
import { createRoads } from "../roads/mesh";

/** Metres from the middle of the sports ground: load the file, and show it. */
export const SPORTS_LOAD = 750;
export const SPORTS_VIEW = 600;

export function createSportsGround(
  load: () => Promise<ArrayBuffer>,
  field: HeightField,
  middle: { readonly x: number; readonly z: number },
) {
  const group = new Group();
  group.name = "Sports ground";
  let started = false;
  async function build() {
    mountRoadBatches(group, createRoads(parseRoads(await load()), field), createRoadMaterials({}));
  }
  return {
    group,
    update(x: number, z: number) {
      const distance = Math.hypot(x - middle.x, z - middle.z);
      group.visible = distance < SPORTS_VIEW;
      if (started || distance > SPORTS_LOAD) return;
      started = true;
      build().catch((error: unknown) => console.warn("Could not load the sports ground", error));
    },
  };
}
