// SPDX-License-Identifier: GPL-3.0-or-later
/** How the game reads each file that it can do without, for the tests of REQ-080. */
import { parseShops } from "../../../src/missions/places";
import { parseRoadGraph } from "../../../src/npc/graph";
import { parseRoads } from "../../../src/roads/format";
import { parseSigns } from "../../../src/signs/data";
import { parseStreetLife } from "../../../src/street";
import { parsePlaces } from "../../../src/wildlife/places";
import type { Manifest } from "../../../src/world";

const json = (bytes: ArrayBuffer): unknown => JSON.parse(new TextDecoder().decode(bytes));

export function parsersOf(
  files: Manifest["files"],
): Record<string, (bytes: ArrayBuffer) => unknown> {
  return {
    [files.roads as string]: parseRoads,
    [files.sports as string]: parseRoads,
    [files.yardTurner as string]: parseRoads,
    [files.yardMarkgraf as string]: parseRoads,
    [files.yardFeldberg as string]: parseRoads,
    [files.streetlife as string]: (bytes) => parseStreetLife(json(bytes)),
    "wildlife.bin.gz": parsePlaces,
    "signs.json": (bytes) => parseSigns(json(bytes)),
    "shops.json": (bytes) => parseShops(json(bytes)),
    "roadgraph.json": (bytes) => parseRoadGraph(json(bytes)),
  };
}

/** Good JSON that is not the file. A street life without lists is an empty one, so it may load. */
export function parsePlacesOf(name: string): ArrayBuffer[] {
  if (!name.endsWith(".json")) return [];
  const wrong = name.startsWith("streetlife") ? ["null", "7"] : ["null", "[]", "{}", "7"];
  return wrong.map((text) => new TextEncoder().encode(text).buffer);
}
