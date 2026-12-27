// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: which errands the area offers and which real place an errand goes to.
import { describe, expect, it } from "vitest";
import { ERRAND_IDS, errandsFrom, type Errand } from "../../../src/missions/errands";
import type { PlaceKind } from "../../../src/missions/places";
import { createRng } from "../../../src/rng";
import { taskText } from "../../../src/ui/missionText";
import { longStreet, place } from "./fixtures";

const HOME = { x: 0, z: -1.5 };
const streets = longStreet();
/** A place on the westbound lane, so its street distance to the start is its x. */
const at = (kind: PlaceKind, x: number) => place(kind, x, -1.5);
const all = [
  at("bakery", 400),
  at("supermarket", 500),
  at("pharmacy", 600),
  at("school", 700),
  at("car_repair", 800),
];

describe("the offered errands", () => {
  it("are three errands and one task when every kind has a place", () => {
    const errands = errandsFrom(HOME, all, streets);
    expect(ERRAND_IDS).toEqual(["bread", "groceries", "medicine", "school"]);
    expect(errands.offered).toEqual(["bread", "groceries", "medicine", "school"]);
    expect(errands.missing).toEqual([]);
  });

  it("leave out a kind without a place", () => {
    const errands = errandsFrom(HOME, [at("pharmacy", 600), at("car_repair", 300)], streets);
    expect(errands.offered).toEqual(["medicine"]);
    expect(errands.missing).toEqual(["bread", "groceries", "school"]);
    expect(errands.choose("bread", createRng(1))).toBeUndefined();
  });

  it("are none without places, as with a broken shops.json", () => {
    const errands = errandsFrom(HOME, [], streets);
    expect(errands.offered).toEqual([]);
    expect(errands.missing).toEqual(ERRAND_IDS);
  });

  it.each([
    [199, false],
    [200, true],
    [1500, true],
    [1501, false],
  ])("take a place at the street distance %d m: %s", (x, taken) => {
    const errands = errandsFrom(HOME, [at("bakery", x)], streets);
    expect(errands.offered.includes("bread")).toBe(taken);
  });

  it.each([
    [99, false],
    [100, true],
    [3000, true],
    [3001, false],
  ])("take a school when the way there is %d m long: %s", (x, taken) => {
    // Both on the eastbound lane. The way there counts, not the way back (REQ-073).
    const start = { x: 0, z: 1.5 };
    const errands = errandsFrom(start, [place("school", x, 1.5)], longStreet(4000));
    expect(errands.offered.includes("school")).toBe(taken);
  });

  it("measure along the street, not as the crow flies", () => {
    // 150 m along the street and 60 m beside it.
    const aside = place("bakery", 150, -61.5);
    expect(errandsFrom(HOME, [aside], streets).offered).toEqual(["bread"]);
  });

  it("leave out a place that no street reaches", () => {
    expect(errandsFrom(HOME, all, { toward: () => ({ from: () => undefined }) }).offered).toEqual(
      [],
    );
  });
});

describe("a chosen errand", () => {
  it("goes to the shop and back home", () => {
    const errand = errandsFrom(HOME, all, streets).choose("bread", createRng(1));
    expect(errand?.limitSeconds).toBeCloseTo(806 / (30 / 3.6), 6);
    expect(errand).toEqual({
      id: "bread",
      place: all[0],
      start: HOME,
      checkpoints: [
        { name: "bakery 400", x: 400, z: -1.5 },
        { kind: "home", name: "Home", x: 0, z: -1.5 },
      ],
      // Out on the eastbound lane, 3 m to the side at both ends, and back on the westbound lane.
      streetMetres: 806,
      limitSeconds: expect.any(Number) as number,
    });
  });

  it("names the goods of each errand", () => {
    const errands = errandsFrom(HOME, all, streets);
    const text = (id: (typeof ERRAND_IDS)[number]) =>
      taskText(errands.choose(id, createRng(1)) as Errand);
    expect(text("bread")).toBe("Buy bread at bakery 400 and bring it home.");
    expect(text("groceries")).toBe("Buy groceries at supermarket 500 and bring them home.");
    expect(text("medicine")).toBe("Fetch medicine from pharmacy 600 and bring it home.");
    expect(text("school")).toBe("Take a forgotten lunch box to school 700.");
  });

  it("ends at the school for the task of a pedestrian", () => {
    const met = { x: 100, z: 1.5 };
    const task = errandsFrom(met, all, streets).choose("school", createRng(1));
    expect(task?.start).toEqual(met);
    expect(task?.checkpoints).toEqual([{ name: "school 700", x: 700, z: -1.5 }]);
    expect(task?.streetMetres).toBe(603);
    expect(task?.limitSeconds).toBeCloseTo(603 / (30 / 3.6), 6);
  });

  it("picks the place with the seed: the same seed, the same place", () => {
    const bakeries = [300, 400, 500, 600].map((x) => at("bakery", x));
    const errands = errandsFrom(HOME, [...bakeries, at("bakery", 1600)], streets);
    const pick = (seed: number) => errands.choose("bread", createRng(seed))?.place.x;
    const seeds = Array.from({ length: 60 }, (_, seed) => seed);
    expect(seeds.map(pick)).toEqual(seeds.map(pick));
    // Every bakery in reach turns up, the one at 1600 m never.
    expect([...new Set(seeds.map(pick))].sort()).toEqual([300, 400, 500, 600]);
  });
});
