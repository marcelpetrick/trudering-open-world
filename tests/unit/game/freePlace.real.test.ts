// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058: on the real map every choice of a vehicle finds a place near by that fits, from between the
// houses, in the yards, in the wood, on the paths, beside walls, in full streets and at the edge.
import { describe, expect, it } from "vitest";
import { createBorder, LINE } from "../../../src/border/shape";
import { VEHICLES } from "../../../src/car/spec";
import { createRandom } from "../../../src/fx/random";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { freePlace, type FreePlaceWorld } from "../../../src/game/freePlace";
import { isOffTracks } from "../../../src/game/keepOff";
import { createRoads } from "../../../src/police/route";
import { clearOfWalls } from "../../../src/police/space";
import { greyPixels, loadRealWorld } from "../realWorld";
import { worldFile } from "../worldFile";

const real = loadRealWorld();
const { insideFootprint } = createCollider(
  parseCollision(worldFile(real.manifest.files.collision)),
  [],
);
const onStreet = (x: number, z: number) => real.surfaceAt(x, z) === "carriageway";
const world: FreePlaceWorld = {
  ...{ roads: createRoads(real.graph), lanes: real.graph.lanes, circles: real.area.circles },
  ...{ grid: () => real.grid, inHouse: insideFootprint, groundAt: real.groundAt, onStreet },
  isTaken: () => false,
};
const { bounds, contains } = real.area;
const border = createBorder(real.area.circles);
const classes = greyPixels("landclass.png");
const WATER = 4;
const isWet = (x: number, z: number) =>
  classes.data[Math.floor(z - bounds.zMin) * classes.width + Math.floor(x - bounds.xMin)] === WATER;

/** In how many of eight directions there is a house so far away. */
const houses = (x: number, z: number, far: number) =>
  Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4).map((angle) =>
    insideFootprint(x + far * Math.sin(angle), z + far * Math.cos(angle)),
  );
const hasSquare = (x: number, z: number, half: number) =>
  clearOfWalls(real.grid, { x, z, heading: 0 }, 0, { long: half, wide: half });
const near = (x: number, z: number, far: number) => (thing: { x: number; z: number }) =>
  Math.hypot(thing.x - x, thing.z - z) < far;
const CELL = 12;
const cellAt = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
/** How many trees each cell has. */
const woods = new Map<string, number>();
for (const { x, z } of real.trees) {
  const cell = cellAt(x, z);
  woods.set(cell, (woods.get(cell) ?? 0) + 1);
}
const parked = real.street.parkedCars.map(([x, z]) => ({ x, z }));

/** Kinds of narrow places; each is asked for places where the figure of the player can stand. */
const KINDS: Record<string, (x: number, z: number) => boolean> = {
  "between houses": (x, z) => {
    const round = houses(x, z, 5);
    return [0, 1, 2, 3].some((i) => round[i] && round[i + 4]);
  },
  "in a yard": (x, z) =>
    houses(x, z, 12).filter(Boolean).length >= 3 && world.roads.near(x, z, 25).length === 0,
  "in the wood": (x, z) => !hasSquare(x, z, 3) && (woods.get(cellAt(x, z)) ?? 0) >= 5,
  "on a path": (x, z) => real.surfaceAt(x, z) === "sidewalk",
  "beside a wall": (x, z) => !hasSquare(x, z, 1),
  "in a full street": (x, z) => onStreet(x, z) && parked.some(near(x, z, 4)),
  "at the edge": (x, z) => border.depth(x, z) < LINE + 9,
};
const PLACES = 80;

/** The same places in each run. */
function placesOf(is: (x: number, z: number) => boolean) {
  const random = createRandom(43);
  const found = [];
  // The number of looks is fixed too: a kind that the map does not have must not run for ever.
  for (let look = 0; look < 2_000_000 && found.length < PLACES; look++) {
    const x = bounds.xMin + random() * (bounds.xMax - bounds.xMin);
    const z = bounds.zMin + random() * (bounds.zMax - bounds.zMin);
    const heading = random() * 2 * Math.PI;
    if (!contains(x, z) || border.depth(x, z) < LINE + 0.5 || !hasSquare(x, z, 0.4)) continue;
    if (!insideFootprint(x, z) && is(x, z)) found.push({ x, z, heading });
  }
  return found;
}

describe.each(Object.entries(KINDS))("%s", (_name, is) => {
  const places = placesOf(is);

  it("the map has enough of them", () => {
    expect(places.length).toBe(PLACES);
  });

  it.each(VEHICLES)(
    "the $id finds a place",
    ({ length, width }) => {
      const size = { long: length / 2, wide: width / 2 };
      const wrong: string[] = [];
      for (const from of places) {
        const work = freePlace(world, { from, size, bodies: () => [] });
        let tries = 1;
        let step = work.next();
        for (; !step.done; step = work.next()) tries++;
        const place = step.value;
        if (!place) {
          wrong.push(`none from ${from.x}, ${from.z}`);
          continue;
        }
        const { x, z, heading } = place;
        const corners = [
          [0, 0],
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ].map(([ahead = 0, aside = 0]) => ({
          x: x + ahead * size.long * Math.sin(heading) + aside * size.wide * Math.cos(heading),
          z: z + ahead * size.long * Math.cos(heading) - aside * size.wide * Math.sin(heading),
        }));
        const well =
          real.isFree(x, z, heading, length, width) &&
          corners.every((at) => !insideFootprint(at.x, at.z) && !isWet(at.x, at.z)) &&
          corners.every((at) => border.depth(at.x, at.z) > LINE + 1) &&
          (onStreet(x, z) || corners.every((at) => isOffTracks(at.x, at.z, 0))) &&
          Math.hypot(x - from.x, z - from.z) < 40 &&
          tries < 5000;
        if (!well) wrong.push(`${x}, ${z} from ${from.x}, ${from.z}, ${tries} tries`);
      }
      expect(wrong).toEqual([]);
    },
    60_000,
  );
});
