// SPDX-License-Identifier: GPL-3.0-or-later
/** The woods of the shipped map as the game has them, for the tests of the wild animals (REQ-092). */
import { createCollider, parseCollision } from "../../../src/game/collision";
import { parseTrees } from "../../../src/game/trees";
import { repackTrees } from "../../../src/look/format2";
import { parseRoadGraph } from "../../../src/npc/graph";
import type { StreetLifeData } from "../../../src/street/furniture";
import type { Manifest } from "../../../src/world";
import { parsePlaces, type Spot } from "../../../src/wildlife/places";
import { greyPixels } from "../realWorld";
import { worldFile, worldJson } from "../worldFile";
import type { Line } from "./woods";

/**
 * Two ways through the wood on the mapped paths (OpenStreetMap, 2026-12-14), as x and z in metres:
 * 1,146 m and 1,133 m. The game does not draw these paths yet.
 */
const WAYS = {
  A: "-1414.3 947.2, -1396.2 940.2, -1386 933.4, -1368.8 922.5, -1354.3 916.7, -1329.5 905.4, -1306.4 899.6, -1298.3 892.9, -1296.6 966.8, -1296.4 973.9, -1295.6 1009.1, -1283.3 1001.4, -1031.1 845.7, -933.8 801.3, -908.6 825.4, -895.7 840.7, -866.6 827.4, -838.8 814.8, -804.7 800.1, -766.7 783.8, -681.5 749.3, -509.6 656.9",
  B: "-1707.6 1123.2, -1687.8 1108.1, -1666.7 1088, -1658.4 1080, -1649.3 1065.3, -1639.8 1061.8, -1627.9 1059.8, -1606.7 1049.5, -1582.3 1036.7, -1550.9 1019.7, -1541.4 1010.6, -1528.6 1023.4, -1513 1050.7, -1514.8 1068.8, -1518.7 1081.3, -1510.8 1107.1, -1504.7 1120, -1453.2 1092.7, -1434.6 1124.5, -1403 1107.6, -1294.5 1056.4, -1255.5 1042.3, -1234.9 1034.8, -1155.2 982.6, -1004.8 890.8, -895.7 840.7, -866.6 827.4, -838.8 814.8, -804.7 800.1",
};
const spotsOf = (way: string): Spot[] =>
  way.split(", ").map((pair) => {
    const [x, z] = pair.split(" ").map(Number) as [number, number];
    return { x, z };
  });
export const ROUTES = { A: spotsOf(WAYS.A), B: spotsOf(WAYS.B) };

function linesOf(points: readonly Spot[]): Line[] {
  return points.slice(1).map((to, index) => [points[index] as Spot, to]);
}

export function loadWoods() {
  const manifest = worldJson("manifest.json") as Manifest;
  const { files, bounds } = manifest;
  const trees = parseTrees(
    repackTrees(worldFile(files.trees), worldFile(files.treeClasses as string)),
  );
  const rings = parseCollision(worldFile(files.collision));
  const street = worldJson(files.streetlife as string) as StreetLifeData;
  const { lanes } = parseRoadGraph(worldJson("roadgraph.json"));
  const mask = greyPixels(files.landclass as string);
  const { xMin, zMin } = bounds as NonNullable<Manifest["bounds"]>;
  return {
    places: parsePlaces(worldFile("wildlife.bin.gz")),
    trees,
    collider: createCollider(rings, trees),
    /** The houses alone. */
    walls: createCollider(rings, []),
    /** The land class of the shipped mask; 2 is forest. */
    classAt: (x: number, z: number) =>
      mask.data[Math.floor(z - zMin) * mask.width + Math.floor(x - xMin)],
    /** The fences and the hedges. */
    fences: [...street.fences, ...street.hedges].flatMap(({ p }) =>
      linesOf(p.map(([x, z]) => ({ x, z }))),
    ),
    lanes: lanes.flatMap(({ xs, zs }) =>
      linesOf(Array.from(xs, (x, index) => ({ x, z: zs[index] as number }))),
    ),
  };
}
