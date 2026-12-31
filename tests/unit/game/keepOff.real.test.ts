// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058, REQ-102: the list of ponds is the water of the shipped map, and the tracks lie on it where
// a street crosses them.
import { expect, it } from "vitest";
import { isOffTracks, PONDS } from "../../../src/game/keepOff";
import { greyPixels, loadRealWorld } from "../realWorld";

const real = loadRealWorld();
/** The colour of water in the map of the ground, one pixel for each metre. */
const WATER = 4;

it("the ponds cover all water of the map, and there is water in each", () => {
  const { data, width } = greyPixels("landclass.png");
  const { xMin, zMin } = real.area.bounds;
  const wet = [...data.keys()]
    .filter((i) => data[i] === WATER)
    .map((i) => ({ x: xMin + (i % width) + 0.5, z: zMin + Math.floor(i / width) + 0.5 }))
    .filter(({ x, z }) => real.area.contains(x, z));
  expect(wet.length).toBeGreaterThan(1000);
  const inPond = ({ x, z }: (typeof wet)[number], [px, pz, radius]: (typeof PONDS)[number]) =>
    Math.hypot(x - px, z - pz) <= radius;
  expect(wet.filter((at) => !PONDS.some((pond) => inPond(at, pond)))).toEqual([]);
  expect(PONDS.filter((pond) => !wet.some((at) => inPond(at, pond)))).toEqual([]);
});

it("the Schmuckerweg crosses the tracks on its bridge, where a vehicle may stand", () => {
  const round = [-6, -3, 0, 3, 6].flatMap((dx) => [-6, -3, 0, 3, 6].map((dz) => [dx, dz] as const));
  const crossing = round
    .map(([dx, dz]) => ({ x: -1712 + dx, z: -1256 + dz }))
    .filter(({ x, z }) => real.surfaceAt(x, z) === "carriageway" && !isOffTracks(x, z, 0));
  expect(crossing.length).toBeGreaterThan(3);
});
