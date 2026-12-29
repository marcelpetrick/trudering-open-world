// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the streets get the quality that the look has chosen, with a stand-in for the road worker.
import { TextureLoader } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { loadRoads } from "../../../src/roads/load";
import { bumpyField, fixtureBuffer } from "./fixture";

const sent: unknown[] = [];

class StandIn {
  onmessage?: (event: { data: unknown }) => void;
  postMessage(message: unknown) {
    sent.push(message);
  }
}

afterEach(() => {
  sent.length = 0;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  ["high", true],
  ["low", false],
] as const)("asks for the gutters and drains on high only (%s)", async (quality, worn) => {
  vi.stubGlobal("Worker", StandIn);
  vi.stubGlobal("document", { baseURI: "http://localhost/" });
  // The address asks for high. A graphics card that cannot draw it makes the look low all the same.
  vi.stubGlobal("window", {
    location: { search: "?quality=high" },
    localStorage: { getItem: () => "high", setItem: () => undefined },
    matchMedia: () => ({ matches: true }),
  });
  vi.spyOn(TextureLoader.prototype, "loadAsync").mockRejectedValue(new Error("no picture"));
  const bytes = fixtureBuffer();
  const field = bumpyField();
  const fetchFile = () => Promise.resolve(new Response(bytes.slice(0)));
  const url = new URL("http://localhost/roads.bin");
  const roads = await loadRoads(url, fetchFile, field, () => undefined, quality);
  void roads.update(0, 0);
  expect(sent).toEqual([
    { bytes, field, worn },
    { x: 0, z: 0 },
  ]);
});
