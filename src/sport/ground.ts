// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-069: the pitches, the running track and their lines at the Feldbergschule. The file has the
 * format of roads.bin, so the same code lays it on the ground. It loads when the player comes near;
 * farther away the aerial photo shows the pitches.
 */
import { Group } from "three";
import type { HeightField } from "../game/terrainHeight";
import { messageOf } from "../guard/parts";
import { createRoadMount } from "../roads/batches";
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
  warn: (text: string) => void,
) {
  const group = new Group();
  group.name = "Sports ground";
  let started = false;
  async function build() {
    const batches = createRoads(parseRoads(await load()), field);
    // The pitches do not fade out like the streets: `update` hides all of them at once. No tile
    // follows, so the buffers need no room for more.
    const mount = createRoadMount(group, createRoadMaterials({}), { reach: Infinity, room: 1 });
    mount({ add: [{ key: "sports", batches }], drop: [] });
  }
  return {
    group,
    update(x: number, z: number) {
      const distance = Math.hypot(x - middle.x, z - middle.z);
      group.visible = distance < SPORTS_VIEW;
      if (started || distance > SPORTS_LOAD) return;
      started = true;
      // The photo of the ground stays (REQ-080).
      build().catch((error: unknown) =>
        warn(`The sports ground did not load: ${messageOf(error)}`),
      );
    },
  };
}
