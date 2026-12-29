// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-045, REQ-016: the file of the street signs arrives through the fetch of the world.
import { expect, it, vi } from "vitest";
import { loadSigns } from "../../../src/signs/load";

const url = new URL("http://localhost/world/signs.json");

it("reads the signs and the streets of the file", async () => {
  const data = {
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
  const fetchFile = vi.fn(() => Promise.resolve(Response.json(data)));
  expect(await loadSigns(url, fetchFile)).toEqual(data);
  expect(fetchFile.mock.calls).toEqual([[url]]);
});

it("has no signs and asks for no file in a world without one", async () => {
  const fetchFile = vi.fn(() => Promise.reject(new Error("not expected")));
  expect(await loadSigns(null, fetchFile)).toEqual({ signs: [], streets: [] });
  expect(fetchFile).not.toHaveBeenCalled();
});

it("refuses a file that is no list of signs", async () => {
  const broken = () => Promise.resolve(Response.json({ streets: [] }));
  await expect(loadSigns(url, broken)).rejects.toThrow("signs.json is malformed");
});
