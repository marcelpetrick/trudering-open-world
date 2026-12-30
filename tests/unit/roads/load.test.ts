// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079, REQ-080, REQ-045: the streets get the quality that the look has chosen, their pictures and
// the tiles near the player, with a stand-in for the road worker.
import { Texture, TextureLoader } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoadViewReply } from "../../../src/roads/batches";
import { parseRoads } from "../../../src/roads/format";
import { loadRoads } from "../../../src/roads/load";
import { createRoads, ROAD_VIEW_CELL } from "../../../src/roads/mesh";
import { bumpyField, fixtureBuffer } from "./fixture";

const sent: unknown[] = [];
let worker: StandIn;

class StandIn {
  onmessage?: (event: { data: RoadViewReply }) => void;
  onerror?: (event: { message: string }) => void;
  readonly terminate = vi.fn();
  constructor() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the test talks to this worker
    worker = this;
  }
  postMessage(message: unknown) {
    sent.push(message);
  }
}

const loadPicture = vi.spyOn(TextureLoader.prototype, "loadAsync");
const warn = vi.fn();
const field = bumpyField();
const bytes = fixtureBuffer();

const load = (quality: "high" | "low" = "high") =>
  loadRoads(
    new URL("http://localhost/roads.bin"),
    () => Promise.resolve(new Response(bytes.slice(0))),
    field,
    warn,
    quality,
  );

beforeEach(() => {
  vi.stubGlobal("Worker", StandIn);
  vi.stubGlobal("document", { baseURI: "http://localhost/" });
  loadPicture.mockRejectedValue(new Error("no picture"));
});

afterEach(() => {
  sent.length = 0;
  warn.mockReset();
  loadPicture.mockReset();
  vi.unstubAllGlobals();
});

it.each([
  ["high", true],
  ["low", false],
] as const)("asks for the gutters and drains on high only (%s)", async (quality, worn) => {
  // The address asks for high. A graphics card that cannot draw it makes the look low all the same.
  vi.stubGlobal("window", {
    location: { search: "?quality=high" },
    localStorage: { getItem: () => "high", setItem: () => undefined },
    matchMedia: () => ({ matches: true }),
  });
  const roads = await load(quality);
  void roads.update(0, 0);
  expect(sent).toEqual([
    { bytes, field, worn },
    { x: 0, z: 0 },
  ]);
});

describe("the pictures of the streets", () => {
  it("puts each picture that arrived on the graphics card, and names the one that did not", async () => {
    const pictures = new Map<string, Texture>();
    loadPicture.mockImplementation((url) => {
      if (url.endsWith("/paving.webp")) return Promise.reject(new Error("404"));
      const picture = new Texture<HTMLImageElement>();
      pictures.set(url, picture);
      return Promise.resolve(picture);
    });
    const roads = await load();
    const uploaded: Texture[] = [];
    roads.warmUp((texture) => uploaded.push(texture));
    expect([...pictures.keys()]).toEqual([
      "http://localhost/textures/roads/asphalt.webp",
      "http://localhost/textures/roads/concrete.webp",
    ]);
    expect(uploaded).toEqual([...pictures.values()]);
    expect(warn.mock.calls).toEqual([
      ["The picture of the paving did not load; the game starts without: 404"],
    ]);
  });
});

describe("the streets around the player", () => {
  it("asks once for each square, and shows the tiles when they arrive", async () => {
    const roads = await load();
    const first = roads.update(1, 1);
    expect(sent.slice(1)).toEqual([{ x: 1, z: 1 }]);
    // While the worker is busy, a step into the next square waits for the running work.
    expect(roads.update(ROAD_VIEW_CELL + 1, 1)).toBe(first);
    expect(sent).toHaveLength(2);
    expect(roads.group.children).toEqual([]);

    const batches = createRoads(parseRoads(bytes), field);
    worker.onmessage?.({ data: { add: [{ key: "0,0", batches }], drop: [] } });
    await first;
    const shown = roads.group.children.length;
    expect(shown).toBe(new Set(batches.map(({ material }) => material)).size);

    // The same square needs nothing; the next one goes to the worker without the file.
    expect(roads.update(2, 2)).toBeUndefined();
    const second = roads.update(ROAD_VIEW_CELL + 1, 1);
    expect(sent.slice(2)).toEqual([{ x: ROAD_VIEW_CELL + 1, z: 1 }]);
    // No tile comes or goes: the streets stay as they are.
    worker.onmessage?.({ data: null });
    await second;
    expect(roads.group.children).toHaveLength(shown);
    expect(warn.mock.calls.filter(([text]) => String(text).includes("view"))).toEqual([]);
  });

  it("REQ-104 asks for the tiles around each view, as soon as one of them is in a new square", async () => {
    const roads = await load();
    const eye = (x: number) => [{ position: { x, z: 1 } }];
    const asked = async (...given: Parameters<typeof roads.update>) => {
      sent.length = 0;
      const task = roads.update(...given);
      worker.onmessage?.({ data: null });
      await task;
      return sent.slice();
    };
    await asked(1, 1);
    expect(await asked(1, 1, eye(500))).toEqual([{ x: 1, z: 1, others: [{ x: 500, z: 1 }] }]);
    expect(await asked(2, 1, eye(501))).toEqual([]);
    expect(await asked(2, 1, eye(500 + ROAD_VIEW_CELL))).toHaveLength(1);
    expect(await asked(2, 1)).toEqual([{ x: 2, z: 1 }]);
  });

  it("stops the worker after an error, says so once, and asks no more", async () => {
    const roads = await load();
    warn.mockReset();
    const task = roads.update(0, 0);
    worker.onerror?.({ message: "out of memory" });
    await expect(task).rejects.toThrow("out of memory");
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls).toEqual([["The view of the roads stopped: out of memory"]]);
    sent.length = 0;
    expect(roads.update(5 * ROAD_VIEW_CELL, 0)).toBeUndefined();
    expect(sent).toEqual([]);
  });
});
