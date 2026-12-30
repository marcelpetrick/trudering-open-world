// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: loads what the meadow needs, after the first picture: a worker reads the map of the lawns
 * (lawnWorker.ts), and the files of the sports ground and the school yards say where the courts are.
 * Without the map there is no meadow, only the ground as before.
 */
import type { Camera, Texture } from "three";
import type { HeightField } from "../game/terrainHeight";
import { WORKER_TIME_LIMIT } from "../fx/softGround";
import type { WorldBounds } from "../game/worldArea";
import { optional } from "../guard/files";
import type { FetchFile } from "../guard/worldFetch";
import { parseRoads, type RoadMesh } from "../roads/format";
import { createRoadQueries } from "../roads/height";
import { meadowGround, type MeadowPlaces } from "./ground";
import type { LawnRequest } from "./lawnBits";
import { createMeadow } from "./meadow";
import { pressesOf, type Who } from "./press";

/** The files with courts, by their names in the manifest. */
export const COURT_FILES = ["sports", "yardTurner", "yardMarkgraf", "yardFeldberg"] as const;

/** Nobody asks how high the courts are. */
const NO_HEIGHTS = {} as HeightField;

/** All that is drawn on these grounds, also their sand, is bare. One index for all is one question. */
export const courtsOf = (meshes: readonly RoadMesh[]) =>
  createRoadQueries(meshes, NO_HEIGHTS).coverAt;

/** The map of the lawns; undefined when this browser cannot read it beside the game. */
export function readLawns(request: LawnRequest): Promise<Uint8Array | undefined> {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined")
    return Promise.resolve(undefined);
  const worker = new Worker(new URL("./lawnWorker.ts", import.meta.url), { type: "module" });
  let limit: ReturnType<typeof setTimeout> | undefined;
  return new Promise<Uint8Array | undefined>((resolve) => {
    limit = setTimeout(resolve, WORKER_TIME_LIMIT, undefined);
    worker.onmessage = ({ data }: MessageEvent<Uint8Array | undefined>) => resolve(data);
    worker.onerror = (event) => {
      event.preventDefault();
      resolve(undefined);
    };
    worker.postMessage(request);
  }).finally(() => {
    clearTimeout(limit);
    worker.terminate();
  });
}

export interface MeadowWorld extends Omit<MeadowPlaces, "lawns" | "bounds" | "courtAt"> {
  readonly area: { readonly bounds: WorldBounds };
  readonly files: Readonly<Record<string, unknown>>;
  readonly manifestUrl: URL;
  readonly fetchFile: FetchFile;
  /** Hears about each file with courts that is missing or broken: the grass grows without them. */
  readonly warn: (text: string) => void;
  /** The aerial photo of the whole world. */
  readonly photo: Texture | undefined;
}

export async function openMeadow(world: MeadowWorld) {
  const { files, area, photo } = world;
  const { landclass, ground } = files;
  if (!photo || typeof landclass !== "string" || typeof ground !== "string") return undefined;
  const load = (file: string) => world.fetchFile(new URL(file, world.manifestUrl));
  const { bounds } = area;
  const [classes, picture, ...grounds] = await Promise.all([
    load(landclass).then((file) => file.blob()),
    load(ground).then((file) => file.blob()),
    ...COURT_FILES.flatMap((name) => {
      const file = files[name];
      if (typeof file !== "string") return [];
      const read = async () => parseRoads(await (await load(file)).arrayBuffer()).meshes;
      return [optional(`The courts of ${file}`, read, [], world.warn)];
    }),
  ]);
  const lawns = await readLawns({
    ...{ classes, photo: picture, width: bounds.xMax - bounds.xMin },
    height: bounds.zMax - bounds.zMin,
  });
  if (!lawns) return undefined;
  const meadow = createMeadow(
    meadowGround({ ...world, bounds, lawns, courtAt: courtsOf(grounds.flat()) }),
    photo,
    bounds,
  );
  return {
    mesh: meadow.mesh,
    /**
     * Shows the grass for the next picture; see createMeadow. Without a camera there is none: with two
     * views its list would go to the graphics card twice in each picture (REQ-104).
     */
    show: (camera: Camera | undefined, who: Who, most?: number) => {
      if (camera) meadow.update(camera, pressesOf(who), most);
      else meadow.mesh.visible = false;
    },
    renew: meadow.renew,
    dispose: meadow.dispose,
  };
}

export type Meadow = NonNullable<Awaited<ReturnType<typeof openMeadow>>>;
