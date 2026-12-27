// SPDX-License-Identifier: GPL-3.0-or-later
// Browser glue: fetch, the page base URL and the image loader need a page, so unit tests
// cannot run it. parseRoads, createRoads and createRoadQueries are unit-tested.
import { Group, TextureLoader, type Texture } from "three";
import type { HeightField } from "../game/terrainHeight";
import { optional } from "../guard/files";
import { messageOf } from "../guard/parts";
import type { FetchFile } from "../guard/worldFetch";
import {
  createRoadMount,
  type RoadBatch,
  type RoadViewReply,
  type RoadViewRequest,
} from "./batches";
import { parseRoads, type RoadMaterial } from "./format";
import { createRoadQueries, surfaceHeight } from "./height";
import { ROAD_MATERIALS, createRoadMaterials, uploadRoadTextures } from "./materials";
import { ROAD_VIEW_CELL } from "./mesh";

const startWorker = () =>
  new Worker(new URL("./roadViewWorker.ts", import.meta.url), { type: "module" });

/** Lays a whole file with the format of roads.bin on the ground, beside the page (REQ-073). */
export function loadGround(bytes: ArrayBuffer, field: HeightField): Promise<RoadBatch[]> {
  const worker = startWorker();
  return new Promise<RoadBatch[]>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<RoadViewReply>) => {
      resolve(data?.add.flatMap(({ batches }) => batches) ?? []);
    };
    worker.onerror = (error) => {
      reject(new Error(error.message));
    };
    worker.postMessage({ bytes, field, whole: true } satisfies RoadViewRequest, [bytes]);
  }).finally(() => {
    worker.terminate();
  });
}

/**
 * Loads roads.bin and the road textures. The view selects nearby detail as the camera moves.
 * Contact uses the road height or the terrain.
 */
export async function loadRoads(
  url: URL,
  fetchFile: FetchFile,
  field: HeightField,
  warn: (text: string) => void,
) {
  const bytes = await (await fetchFile(url)).arrayBuffer();
  const data = parseRoads(bytes);
  const loader = new TextureLoader();
  const textures: Partial<Record<RoadMaterial, Texture>> = {};
  const materials = Object.entries(ROAD_MATERIALS) as [
    RoadMaterial,
    typeof ROAD_MATERIALS.asphalt,
  ][];
  await Promise.all(
    materials.map(async ([name, { texture }]) => {
      if (!texture) return;
      const textureUrl = new URL(
        `${import.meta.env.BASE_URL}textures/roads/${texture}`,
        document.baseURI,
      );
      // Without its picture a surface has its plain colour (REQ-080).
      const picture = await optional(
        `The picture of the ${name}`,
        () => loader.loadAsync(textureUrl.href),
        undefined,
        warn,
      );
      if (picture) textures[name] = picture;
    }),
  );
  const { heightAt, surfaceAt, coverAt } = createRoadQueries(data.meshes, field);
  const group = new Group();
  group.name = "roads";
  const roadMaterials = createRoadMaterials(textures, true);
  const mount = createRoadMount(group, roadMaterials);
  const worker = startWorker();
  let initial: RoadViewRequest | undefined = { bytes, field };
  let previousCell = "";
  let pending: Promise<void> | undefined;
  let failed = false;
  return {
    group,
    /** The parsed road surfaces, for the minimap (REQ-054). */
    meshes: data.meshes,
    tileSize: data.tileSize,
    groundAt: surfaceHeight(heightAt, field),
    surfaceAt,
    coverAt,
    /** Uploads the road pictures; call it once while the game loads. */
    warmUp: (upload: (texture: Texture) => void) => uploadRoadTextures(roadMaterials, upload),
    update(x: number, z: number) {
      // A moving camera retries with its newest position on the next frame.
      if (failed || pending) return pending;
      const cell = `${Math.floor(x / ROAD_VIEW_CELL)},${Math.floor(z / ROAD_VIEW_CELL)}`;
      if (cell === previousCell) return;
      previousCell = cell;
      const task = new Promise<void>((resolve, reject) => {
        worker.onmessage = ({ data }: MessageEvent<RoadViewReply>) => {
          if (data) mount(data);
          pending = undefined;
          resolve();
        };
        worker.onerror = (error) => {
          failed = true;
          pending = undefined;
          worker.terminate();
          reject(new Error(error.message));
        };
      });
      // During gameplay the old tiles stay visible while the next one is prepared.
      void task.catch((error: unknown) =>
        warn(`The view of the roads stopped: ${messageOf(error)}`),
      );
      pending = task;
      if (initial) {
        worker.postMessage(initial, [bytes]);
        initial = undefined;
      }
      worker.postMessage({ x, z } satisfies RoadViewRequest);
      return task;
    },
  };
}
