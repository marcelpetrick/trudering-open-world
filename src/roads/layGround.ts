// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: a whole file with the format of roads.bin, laid on the ground beside the page.
import type { HeightField } from "../game/terrainHeight";
import type { RoadBatch, RoadViewReply, RoadViewRequest } from "./batches";

export const startRoadWorker = () =>
  new Worker(new URL("./roadViewWorker.ts", import.meta.url), { type: "module" });

/** The worker is there for this file alone, and it ends with it. */
export function layGround(bytes: ArrayBuffer, field: HeightField): Promise<RoadBatch[]> {
  const worker = startRoadWorker();
  return new Promise<RoadBatch[]>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<NonNullable<RoadViewReply>>) => {
      resolve(data.add.flatMap(({ batches }) => batches));
    };
    worker.onerror = ({ message }) => {
      reject(new Error(message || "the worker did not start"));
    };
    worker.postMessage({ bytes, field, whole: true } satisfies RoadViewRequest, [bytes]);
  }).finally(() => {
    worker.terminate();
  });
}
