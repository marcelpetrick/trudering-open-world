// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-081: where the ground is soft enough for the tracks of a vehicle. A worker reads the map
 * (softBits.ts), because the browser stops the page while it decodes a big picture. Where a browser
 * has no canvas in a worker, or the worker fails, the page reads the map itself.
 */
import type { WorldBounds } from "../game/worldArea";
import { browserTools, readSoftBits, type SoftBitsRequest, type SoftGroundTools } from "./softBits";

/** The share of soft ground around a point: 1 on a lawn, 0 on paved land, between them at the edge. */
export type SoftGround = (x: number, z: number) => number;

/** The page reads the map itself when the worker needs longer than this (ms). */
export const WORKER_TIME_LIMIT = 20_000;

/** The map from a worker; undefined when this browser cannot do that or the worker fails. */
async function readAside(request: SoftBitsRequest): Promise<Uint8Array | undefined> {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return undefined;
  let worker: Worker | undefined;
  let limit: ReturnType<typeof setTimeout> | undefined;
  try {
    const started = new Worker(new URL("./softGroundWorker.ts", import.meta.url), {
      type: "module",
    });
    worker = started;
    return await new Promise((resolve) => {
      limit = setTimeout(resolve, WORKER_TIME_LIMIT, undefined);
      started.onmessage = ({ data }: MessageEvent<Uint8Array | undefined>) => resolve(data);
      started.onerror = (event) => {
        event.preventDefault();
        resolve(undefined);
      };
      started.postMessage(request);
    });
  } catch {
    return undefined;
  } finally {
    clearTimeout(limit);
    worker?.terminate();
  }
}

export async function loadSoftGround(
  classesUrl: string,
  photoUrl: string,
  { xMin, zMin, xMax, zMax }: WorldBounds,
  tools: SoftGroundTools = browserTools,
): Promise<SoftGround> {
  const [width, height] = [xMax - xMin, zMax - zMin];
  const request = { classesUrl, photoUrl, width, height };
  const bits = (await readAside(request)) ?? (await readSoftBits(request, tools));
  return (x, z) => {
    const [column, row] = [Math.floor(x - xMin), Math.floor(z - zMin)];
    if (column < 1 || row < 1 || column >= width - 1 || row >= height - 1) return 0;
    let count = 0;
    for (let y = row - 1; y <= row + 1; y++)
      for (let cell = y * width + column - 1; cell <= y * width + column + 1; cell++)
        count += ((bits[cell >> 3] as number) >> (cell & 7)) & 1;
    // A third of the nine cells is the far side of an edge or the noise of the photo.
    return Math.min(1, Math.max(0, (count - 3) / 4));
  };
}
