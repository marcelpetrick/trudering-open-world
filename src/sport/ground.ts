// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-069: the pitches, the running track and their lines at the Feldbergschule, and REQ-018: the
 * courts and the sand of the three school yards. Each ground is a file with the format of roads.bin,
 * so the road worker lays it on the ground (src/roads/layGround.ts): that takes up to 0.6 s,
 * and the page would stand still for so long. It loads when the player comes near; farther away the
 * aerial photo shows it.
 */
import { Group, type Object3D } from "three";
import { messageOf } from "../guard/parts";
import { nearest, placesOf, type Eye } from "../look/eyes";
import { createRoadMount, type RoadBatch } from "../roads/batches";
import { createRoadMaterials } from "../roads/materials";
import type { YardName } from "../world";

interface Spot {
  readonly x: number;
  readonly z: number;
}

/** The part of the manifest that tells which grounds there are. */
export interface GroundPlaces {
  readonly files: Readonly<Partial<Record<"sports" | YardName, string>>>;
  readonly sports?: Spot;
  readonly yards?: Readonly<Partial<Record<YardName, Spot>>>;
}

/** Builds the shaders of a part that is not in the picture yet. */
export type Compile = (part: Object3D) => Promise<unknown>;

const SPORTS_NAME = "Sports ground";
const YARD_NAMES: Readonly<Record<YardName, string>> = {
  yardTurner: "Yard of the Turnerschule",
  yardMarkgraf: "Yard of the Markgrafenschule",
  yardFeldberg: "Yard of the Feldbergschule",
};

/** Metres from the middle of a ground: load the file, and show it. */
export const SPORTS_LOAD = 750;
export const SPORTS_VIEW = 600;

export function createSportsGround(
  load: () => Promise<RoadBatch[]>,
  middle: Spot,
  warn: (text: string) => void,
  {
    name = SPORTS_NAME,
    compile,
  }: { readonly name?: string; readonly compile?: Compile | undefined } = {},
) {
  const group = new Group();
  group.name = name;
  let loading: Promise<void> | undefined;
  let failed = false;
  async function build() {
    const batches = await load();
    // The pitches do not fade out like the streets: `update` hides all of them at once. No tile
    // follows, so the buffers need no room for more.
    const made = new Group();
    const mount = createRoadMount(made, createRoadMaterials({}), { reach: Infinity, room: 1 });
    mount({ add: [{ key: "sports", batches }], drop: [] });
    // REQ-073: else the first picture that shows the ground waits 0.1 s and more for its shaders.
    await compile?.(made);
    group.add(...made.children);
  }
  return {
    group,
    /** `others`: the cameras of the other views (REQ-104). */
    update(x: number, z: number, others?: readonly Eye[]) {
      const distance = nearest(placesOf(x, z, others), (eye) =>
        Math.hypot(eye.x - middle.x, eye.z - middle.z),
      );
      group.visible = distance < SPORTS_VIEW;
      if (distance > SPORTS_LOAD) {
        // The next visit tries again.
        if (failed) loading = undefined;
        failed = false;
        return;
      }
      // The photo of the ground stays (REQ-080).
      loading ??= build().catch((error: unknown) => {
        failed = true;
        warn(
          `The ${name.charAt(0).toLowerCase()}${name.slice(1)} did not load: ${messageOf(error)}`,
        );
      });
    },
    settled: () => loading,
  };
}

/** The sports ground and the school yards that the world has. Each one loads and fails alone. */
export function createGrounds(
  { files, sports, yards = {} }: GroundPlaces,
  load: (file: string) => Promise<RoadBatch[]>,
  warn: (text: string) => void,
  compile?: Compile,
) {
  const known = [
    { name: SPORTS_NAME, file: files.sports, middle: sports },
    ...(Object.keys(YARD_NAMES) as YardName[]).map((key) => ({
      name: YARD_NAMES[key],
      file: files[key],
      middle: yards[key],
    })),
  ];
  const grounds = known.flatMap(({ name, file, middle }) =>
    file && middle ? [createSportsGround(() => load(file), middle, warn, { name, compile })] : [],
  );
  return {
    groups: grounds.map(({ group }) => group),
    update(x: number, z: number, others?: readonly Eye[]) {
      for (const ground of grounds) ground.update(x, z, others);
    },
    /** Ends when all that loads now is there or has failed, so a picture is the same each time. */
    async settled() {
      for (const ground of grounds) await ground.settled();
    },
  };
}
