// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075, REQ-080: the file of the stars, and a night without stars when it is broken or missing.
import { describe, expect, it } from "vitest";
import { loadStars } from "../../../src/night/stars";

/** The same bytes as SAMPLE in tests/tools/test_cut_stars.py: Sirius, Vega, Aldebaran. */
const SAMPLE =
  "5354413103000000" + "912778f970ffcdd9ff" + "136d260f0300ccd8ff" + "f21a73065700ffcd98";

const bytesOf = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16)).buffer;
const read = (hex: string) => loadStars(() => Promise.resolve(bytesOf(hex)));

describe("loadStars", () => {
  it("reads place, magnitude and colour of each star", async () => {
    expect(await read(SAMPLE)).toEqual({
      stars: [
        { ra: 101.29, dec: -16.72, magnitude: -1.44, colour: [205, 217, 255] },
        { ra: 279.23, dec: 38.78, magnitude: 0.03, colour: [204, 216, 255] },
        { ra: 68.98, dec: 16.51, magnitude: 0.87, colour: [255, 205, 152] },
      ],
      problem: undefined,
    });
  });

  it("takes the last right ascension and both poles", async () => {
    const { stars } = await read("5354413102000000" + "9f8cd8dc0000ffffff" + "000028230000ffffff");
    expect(stars.map(({ ra, dec }) => [ra, dec])).toEqual([
      [359.99, -90],
      [0, 90],
    ]);
  });

  it.each([
    ["an empty file", "", "has no head of a star file"],
    ["another file", "3c21646f63747970653e", "has no head of a star file"],
    ["no star", "5354413100000000", "has 8 bytes for 0 stars"],
    ["a file cut short", SAMPLE.slice(0, -2), "has 34 bytes for 3 stars"],
    ["a file that is too long", SAMPLE + "00", "has 36 bytes for 3 stars"],
    ["a right ascension of 360", "5354413101000000a08c00000000ffffff", "star 0 has wrong numbers"],
    ["a declination above 90", "5354413101000000000029230000ffffff", "star 0 has wrong numbers"],
    ["a declination below -90", "53544131010000000000d7dc0000ffffff", "star 0 has wrong numbers"],
    [
      "a star that is brighter than the one before",
      "5354413102000000" + "000000000100ffffff" + "000000000000ffffff",
      "star 1 has wrong numbers",
    ],
  ])("gives no stars and the reason for %s", async (_name, hex, reason) => {
    const { stars, problem } = await read(hex);
    expect(stars).toEqual([]);
    expect(problem).toBe(`The file of the stars did not load; the game starts without: ${reason}`);
  });

  it("gives no stars and the reason for a missing file", async () => {
    const missing = () => Promise.reject(new Error("HTTP 404"));
    expect(await loadStars(missing)).toEqual({
      stars: [],
      problem: "The file of the stars did not load; the game starts without: HTTP 404",
    });
  });
});
