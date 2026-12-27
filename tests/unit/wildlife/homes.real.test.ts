// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092, CR-21.2: the homes in the shipped map, those at the edges of the wood on their own.
import { describe, expect, it } from "vitest";
import { makeHomes, type Home } from "../../../src/wildlife/homes";
import type { Spot } from "../../../src/wildlife/places";
import { loadWoods } from "./realWoods";
import { distanceTo, type Line } from "./woods";

const { places, collider, walls, classAt, fences, lanes } = loadWoods();
const visits = Array.from({ length: 50 }, (_, index) => makeHomes(places, index + 1, collider));
const round = (reach: number) =>
  Array.from({ length: 16 }, (_, i): [number, number] => [
    reach * Math.sin((i * Math.PI) / 8),
    reach * Math.cos((i * Math.PI) / 8),
  ]);
const atEdge = ({ x, z }: Spot) => round(30).some(([dx, dz]) => classAt(x + dx, z + dz) !== 2);
const nearest = (lines: readonly Line[], spots: readonly Spot[]) =>
  Math.min(...spots.map((spot) => Math.min(...lines.map((line) => distanceTo(line, spot)))));

function check(homes: readonly Home[]) {
  const spots = homes.flatMap((home) => home.spots);
  for (const { x, z } of spots) {
    expect(classAt(x, z)).toBe(2);
    for (const [dx, dz] of round(1)) expect(classAt(x + dx, z + dz)).toBe(2);
    expect(walls.insideFootprint(x, z)).toBe(false);
    expect(walls.clearance(x, z, 1)).toBe(1);
    expect(collider.clearance(x, z, 0.6)).toBe(0.6);
  }
  // Each ten-th of them, because there are 9,000 lines.
  const some = spots.filter((_, index) => index % 10 === 0);
  expect(nearest(fences, some)).toBeGreaterThan(1);
  expect(nearest(lanes, some)).toBeGreaterThan(9);
}

/** The checks go through all homes of 50 visits: a loaded machine needs more than 5 s (ms). */
const LONG = 60_000;

describe("REQ-092 the homes in the shipped map", () => {
  it("hold 53,910 places, as the pipeline counts", () => {
    expect(places.count).toBe(53_910);
  });

  it("have many fawns and few wolves in each of 50 visits", () => {
    for (const homes of visits) {
      const count = (kind: Home["kind"]) =>
        homes.filter((home) => home.kind === kind).flatMap(({ spots }) => spots).length;
      expect(count("fawn")).toBeGreaterThan(120);
      expect(count("wolf")).toBeLessThanOrEqual(5);
    }
  });

  it.each(["fawn", "wolf"] as const)(
    "have each %s at the edge of a wood on free ground",
    (kind) => {
      const homes = visits.flat().filter((home) => home.kind === kind && atEdge(home));
      expect(homes.length).toBeGreaterThan(20);
      check(homes);
    },
    LONG,
  );

  it(
    "have all others on free ground too",
    () => {
      check(visits.flat().filter((home) => !atEdge(home)));
    },
    LONG,
  );
});
