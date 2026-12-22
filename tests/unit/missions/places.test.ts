// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: shops.json is checked before use, and broken or missing data only switches missions off.
import { describe, expect, it } from "vitest";
import { parseShops, shopsOrNone, shopsUrl } from "../../../src/missions/places";
import { place } from "./fixtures";

const record = place("bakery", 12.5, -40, { name: "Bäckerei Müller 🥨" });
const file = (...places: unknown[]) => ({ format: 1, places });

describe("parseShops", () => {
  it("returns the places of a valid file", () => {
    expect(parseShops(file(record))).toEqual([record]);
    expect(parseShops(file())).toEqual([]);
  });

  it("accepts every kind of place", () => {
    const kinds = ["bakery", "supermarket", "pharmacy", "car_repair", "school"] as const;
    const places = kinds.map((kind) => place(kind, 0, 0));
    expect(parseShops(file(...places)).map(({ kind }) => kind)).toEqual(kinds);
  });

  const broken: [string, unknown, string][] = [
    ["null", null, "the document is not an object"],
    ["a list", [], "the document is not an object"],
    ["another format", { format: 2, places: [] }, "unknown format"],
    ["no places", { format: 1 }, "places is not a list"],
    ["a place that is no object", file(3), "a place is not an object"],
    ["no id", file({ ...record, id: undefined }), "a place has no id"],
    ["an empty name", file({ ...record, name: "" }), "a place has no name"],
    ["an unknown kind", file({ ...record, kind: "bank" }), "a place has an unknown kind"],
    ["a text position", file({ ...record, x: "1" }), "a position is not a number"],
    ["an infinite position", file({ ...record, z: Infinity }), "a position is not a number"],
    ["no sign", file({ ...record, sign: null }), "a sign is not an object"],
    [
      "a sign without a heading",
      file({ ...record, sign: { x: 1, z: 2 } }),
      "a sign heading is not a number",
    ],
    ["no visit point", file({ ...record, visit: [1, 2] }), "a visit point is not an object"],
  ];
  it.each(broken)("rejects %s", (_name, document, reason) => {
    expect(() => parseShops(document)).toThrow(`shops.json is malformed: ${reason}.`);
  });
});

describe("shopsUrl", () => {
  const manifestUrl = new URL("https://example.org/world/manifest.json");

  it("points beside the manifest", () => {
    expect(shopsUrl({ shops: "shops.json" }, manifestUrl)?.href).toBe(
      "https://example.org/world/shops.json",
    );
  });

  it.each([{}, { shops: "" }, { shops: 7 }])("is null for %j", (files) => {
    expect(shopsUrl(files, manifestUrl)).toBeNull();
  });
});

describe("shopsOrNone", () => {
  it("returns the loaded places without a warning", async () => {
    const warnings: string[] = [];
    const load = () => Promise.resolve(file(record));
    expect(await shopsOrNone(load, (text) => warnings.push(text))).toEqual([record]);
    expect(warnings).toEqual([]);
  });

  it.each([
    [() => Promise.reject(new Error("HTTP 404")), "HTTP 404"],
    [() => Promise.resolve({}), "shops.json is malformed: unknown format."],
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a loader may reject with any value
    [() => Promise.reject("offline"), "offline"],
  ])("has no places and one warning when loading fails (%#)", async (load, reason) => {
    const warnings: string[] = [];
    expect(await shopsOrNone(load, (text) => warnings.push(text))).toEqual([]);
    expect(warnings).toEqual([`Missions are off: ${reason}`]);
  });
});
