// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-033, A-55: local house colours and the share of brick houses.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  buildingSeed,
  calmColour,
  localStyles,
  PLASTER_COLOURS,
  type OsmRows,
} from "../../../src/look/houseRules";
import { BALCONIES, PUBLIC_USE, SHUTTERS, type HouseStyles } from "../../../src/look/houseStyle";

const house = (finish: "plaster" | "brick" | "clinker" | "wood" | "concrete", colour: string) =>
  [finish, colour, "roof_tiles", 2, 1, false, null] as const;

/** An untagged row of the appearance table, with the given wall colour and material. */
const row = (colour: string | null = null, material: string | null = null) =>
  ["house", colour, null, material, null, null] as const;

// (key >>> 4) % 5 is 3 for KEEP and 0 for CHANGE.
const KEEP = 3 << 4;
const CHANGE = 5 << 4;

describe("calmColour", () => {
  it("keeps colours whose channels lie at most 88 levels apart", () => {
    expect(calmColour("#f0e2c7")).toBe("#f0e2c7");
    expect(calmColour("#986440")).toBe("#986440");
    expect(calmColour("#986540")).toBe("#986540");
  });

  it("makes a loud mapped yellow and orange pale, and darkens them to a level that paint reaches", () => {
    expect(calmColour("#f9f06b")).toBe("#f2ed9c");
    expect(calmColour("#ffa348")).toBe("#f2c89e");
    // One level more than the limit.
    expect(calmColour("#993f7f")).toBe("#994180");
  });

  it("darkens pure white to white paint, and keeps white paint", () => {
    expect(calmColour("#ffffff")).toBe("#f2f2f2");
    expect(calmColour("#f2f2f2")).toBe("#f2f2f2");
  });

  it("writes a channel below 16 with two digits", () => {
    expect(calmColour("#0a0b0c")).toBe("#0a0b0c");
  });
});

describe("localStyles", () => {
  it("turns untagged brick and clinker into plaster, except for one house in five", () => {
    const styles = localStyles(
      { [KEEP]: house("brick", "#b98169"), [CHANGE]: house("clinker", "#a4775e") },
      {},
    );
    expect(styles[KEEP]).toEqual(house("brick", "#b98169"));
    expect(styles[CHANGE]).toEqual(house("plaster", PLASTER_COLOURS[0] as string));
  });

  it("keeps the brick that OpenStreetMap names", () => {
    const styles = localStyles(
      { [CHANGE]: house("brick", "#b98169") },
      { [CHANGE]: row(null, "brick") },
    );
    expect(styles[CHANGE]).toEqual(house("brick", "#b98169"));
  });

  it("shows a mapped wall colour as plaster in that colour, calmed", () => {
    const rows = { [CHANGE]: row("#f9f06b"), [KEEP]: row("#ffffff") };
    const styles = localStyles(
      { [CHANGE]: house("brick", "#f9f06b"), [KEEP]: house("brick", "#ffffff") },
      rows,
    );
    expect(styles[CHANGE]).toEqual(house("plaster", "#f2ed9c"));
    expect(styles[KEEP]).toEqual(house("plaster", "#f2f2f2"));
  });

  it("picks the colour of an untagged plaster house from the local palette by its key", () => {
    const key = 7 << 7;
    expect(localStyles({ [key]: house("plaster", "#b9ccd7") }, { [key]: row() })[key]).toEqual(
      house("plaster", PLASTER_COLOURS[7] as string),
    );
  });

  it("calms tagged concrete and leaves wood as it is", () => {
    const styles = localStyles(
      { 1: house("concrete", "#f9f06b"), 2: house("wood", "#f9f06b") },
      { 1: row("#f9f06b"), 2: row("#f9f06b") },
    );
    expect(styles[1]?.[1]).toBe("#f2ed9c");
    expect(styles[2]?.[1]).toBe("#f9f06b");
  });

  it("marks schools, shops, offices and halls, so that they are dark at night (REQ-075)", () => {
    const details = (tag: string | null, given: number) => {
      const styles = { 1: ["plaster", "#efe2c2", "roof_tiles", 2, given, false, null] } as const;
      return localStyles(styles, { 1: [tag, null, null, null, null, null] })[1]?.[4];
    };
    for (const tag of ["school", "kindergarten", "retail", "supermarket", "office", "church"])
      expect(details(tag, 0), tag).toBe(PUBLIC_USE);
    // The shutters and balconies of the house stay.
    expect(details("school", SHUTTERS)).toBe(SHUTTERS + PUBLIC_USE);
    expect(details("commercial", BALCONIES)).toBe(BALCONIES + PUBLIC_USE);
    for (const tag of ["house", "apartments", "hotel", "yes", null])
      expect(details(tag, SHUTTERS), String(tag)).toBe(SHUTTERS);
    expect(localStyles({ 1: house("wood", "#986440") }, {})[1]?.[4]).toBe(SHUTTERS);
  });

  it("makes the four bus shelters of the survey plain shelters without a door (A-60)", () => {
    const hut = ["plaster", "#efe2c2", "roof_tiles", 1, 1, false, [2, 0.8, 1, 2.1]] as const;
    const styles = localStyles(
      { 7310721: hut, 2069663: hut, 15290222: hut, 1614857: hut, 7310722: hut },
      {},
    );
    for (const id of [7310721, 2069663, 15290222, 1614857])
      expect(styles[id]).toEqual(["concrete", "#c4c6c3", "metal", 0, 0, false, null]);
    expect(styles[7310722]?.slice(3)).toEqual(hut.slice(3));
  });

  it("leaves 3 to 8 % brick and at least 8 plaster colours in the shipped area", () => {
    const table = JSON.parse(
      gunzipSync(
        readFileSync(
          new URL(
            "../../../web/public/world/turnerschule/building-appearance-osm.json.gz",
            import.meta.url,
          ),
        ),
      ).toString("utf8"),
    ) as { facades: HouseStyles; rows: OsmRows };
    const homes = (styles: HouseStyles) =>
      Object.values(styles).filter(([, , , storeys, , garage]) => storeys > 0 && !garage);
    const share = (styles: HouseStyles) => {
      const all = homes(styles);
      return (
        all.filter(([finish]) => finish === "brick" || finish === "clinker").length / all.length
      );
    };
    expect(share(table.facades)).toBeGreaterThan(0.25);
    const local = localStyles(table.facades, table.rows);
    expect(Object.keys(local)).toHaveLength(Object.keys(table.facades).length);
    expect(share(local)).toBeGreaterThan(0.03);
    expect(share(local)).toBeLessThan(0.08);
    const colours = new Set(homes(local).flatMap(([f, c]) => (f === "plaster" ? [c] : [])));
    expect(colours.size).toBeGreaterThanOrEqual(8);
  });
});

describe("buildingSeed", () => {
  it("gives a stable whole number from 0 to 255 that differs between neighbours", () => {
    expect(buildingSeed(0)).toBe(0);
    expect(buildingSeed(1)).toBe(158);
    expect(buildingSeed(2)).toBe(60);
    const seeds = Array.from({ length: 4000 }, (_, id) => buildingSeed(id));
    expect(Math.min(...seeds)).toBe(0);
    expect(Math.max(...seeds)).toBe(255);
    expect(seeds.every(Number.isInteger)).toBe(true);
  });
});
