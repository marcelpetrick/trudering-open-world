// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: the entry of the houses. The game loads this module when the first door is near, and
 * gets a function that makes the inside of the house behind a door.
 */
import type { Mesh } from "three";
import type { OsmRows } from "../look/houseRules";
import type { Place } from "../missions/places";
import type { HouseDoor } from "./doors";
import { readFacts } from "./facts";
import { createHouse, type House, type HouseOptions } from "./house";

export interface OpenOptions extends Omit<HouseOptions, "facts"> {
  /** The drawn walls of all houses. */
  readonly meshes: readonly Mesh[];
  readonly places: Promise<readonly Place[]>;
  /** The file with the OpenStreetMap tags; the browser still has it from the start of the game. */
  readonly appearance: URL | undefined;
  readonly fetchFile: (url: URL, init: RequestInit) => Promise<Response>;
  /** True inside the footprint of a house. */
  readonly inHouse: (x: number, z: number) => boolean;
}

/** The tags by building; none when the file is missing or broken: the size then decides. */
async function loadTags(
  url: URL | undefined,
  fetchFile: OpenOptions["fetchFile"],
): Promise<OsmRows> {
  if (!url) return {};
  try {
    const response = await fetchFile(url, { cache: "force-cache" });
    // A server may send the packed file with Content-Encoding; the browser then unpacks it.
    const source = response.headers.has("content-encoding")
      ? response
      : new Response(response.body?.pipeThrough(new DecompressionStream("gzip")));
    return ((await source.json()) as { rows?: OsmRows }).rows ?? {};
  } catch {
    return {};
  }
}

export async function openHouses(options: OpenOptions): Promise<(door: HouseDoor) => House> {
  const { meshes, appearance, fetchFile, inHouse } = options;
  const [rows, places] = await Promise.all([loadTags(appearance, fetchFile), options.places]);
  const mesh = meshes.find(({ geometry }) => geometry.hasAttribute("lookDoor"));
  return (door) => {
    if (!mesh) throw new Error("The walls of the houses are missing.");
    const tagOf = (building: number) => {
      const tag = rows[building]?.[0];
      return typeof tag === "string" ? tag : undefined;
    };
    return createHouse({ ...options, facts: readFacts({ mesh, door, tagOf, places, inHouse }) });
  };
}
