// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { parseSigns, signsOrNone, signsUrl } from "../../../src/signs/data";
import { createStreetLookup } from "../../../src/signs/streetLookup";
import manifest from "../../../web/public/world/turnerschule/manifest.json";
import world from "../../../web/public/world/turnerschule/signs.json";

const valid = {
  signs: [{ x: 1.5, z: -2, plates: [{ name: "Turnerstraße", heading: 0.5 }] }],
  streets: [
    {
      name: "Turnerstraße",
      points: [
        [0, 0],
        [10.5, -3],
      ],
    },
  ],
};

describe("signs.json", () => {
  it("reads the sign posts and the named street lines", () => {
    expect(parseSigns(structuredClone(valid))).toEqual(valid);
  });

  it("accepts a world without signs", () => {
    expect(parseSigns({ signs: [], streets: [] })).toEqual({ signs: [], streets: [] });
  });

  it.each([
    ["a document that is not an object", null],
    ["a missing signs list", { streets: [] }],
    ["a missing streets list", { signs: [] }],
    ["a sign that is not an object", { ...valid, signs: [7] }],
    ["a post position that is not a number", { ...valid, signs: [{ ...valid.signs[0], x: "1" }] }],
    ["a post position that is not finite", { ...valid, signs: [{ ...valid.signs[0], z: null }] }],
    ["a sign without plates", { ...valid, signs: [{ x: 0, z: 0, plates: [] }] }],
    [
      "a sign with three plates",
      {
        ...valid,
        signs: [{ x: 0, z: 0, plates: Array.from({ length: 3 }, () => valid.signs[0]?.plates[0]) }],
      },
    ],
    [
      "a plate without a name",
      { ...valid, signs: [{ x: 0, z: 0, plates: [{ name: "", heading: 0 }] }] },
    ],
    [
      "a plate heading that is not a number",
      { ...valid, signs: [{ x: 0, z: 0, plates: [{ name: "A", heading: "0" }] }] },
    ],
    ["a street without a name", { ...valid, streets: [{ name: "", points: [[0, 0]] }] }],
    ["a street without points", { ...valid, streets: [{ name: "A", points: [] }] }],
    ["a street point that is not a pair", { ...valid, streets: [{ name: "A", points: [[1]] }] }],
    [
      "a street point that is not finite",
      {
        ...valid,
        streets: [
          {
            name: "A",
            points: [
              [0, 0],
              [1, Infinity],
            ],
          },
        ],
      },
    ],
  ])("rejects %s", (_, document) => {
    expect(() => parseSigns(document)).toThrow("signs.json");
  });

  it("holds the real slice: at most two plates per post, and Turnerstraße at the spawn point", () => {
    const { signs, streets } = parseSigns(world);
    expect(signs.length).toBeGreaterThan(100);
    expect(signs.every(({ plates }) => plates.length >= 1 && plates.length <= 2)).toBe(true);
    const [x, , z] = manifest.spawn.player;
    expect(createStreetLookup(streets)(x as number, z as number)).toBe("Turnerstraße");
    expect(manifest.files.signs).toBe("signs.json");
    expect(manifest.counts.signs).toBe(signs.length);
  });
});

describe("signs.json location and failures", () => {
  const manifestUrl = new URL("https://example.org/game/world/turnerschule/manifest.json");

  it("resolves files.signs next to the manifest", () => {
    expect(signsUrl({ terrain: "terrain.bin", signs: "signs.json" }, manifestUrl)?.href).toBe(
      "https://example.org/game/world/turnerschule/signs.json",
    );
  });

  it.each([
    ["has no signs entry", { terrain: "terrain.bin" }],
    ["names no file", { signs: "" }],
    ["names a non-string", { signs: 7 }],
  ])("returns no URL when the manifest %s", (_, files) => {
    expect(signsUrl(files, manifestUrl)).toBeNull();
  });

  it("passes loaded signs through without a warning", async () => {
    const warnings: string[] = [];
    const data = { signs: [], streets: [{ name: "A", points: [[0, 0] as const] }] };
    expect(
      await signsOrNone(
        () => Promise.resolve(data),
        (text) => warnings.push(text),
      ),
    ).toBe(data);
    expect(warnings).toEqual([]);
  });

  it("warns and returns no signs when loading fails", async () => {
    const warnings: string[] = [];
    const fail = () => Promise.reject(new Error("Could not load /signs.json (HTTP 500)."));
    expect(await signsOrNone(fail, (text) => warnings.push(text))).toEqual({
      signs: [],
      streets: [],
    });
    expect(warnings).toEqual(["Street signs are off: Could not load /signs.json (HTTP 500)."]);
  });

  it("warns with the thrown value when it is not an Error", async () => {
    const warnings: string[] = [];
    await signsOrNone(
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the test needs a value that is not an Error
      () => Promise.reject("offline"),
      (text) => warnings.push(text),
    );
    expect(warnings).toEqual(["Street signs are off: offline"]);
  });
});
