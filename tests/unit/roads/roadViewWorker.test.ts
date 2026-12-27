// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-045: the road worker's message handler, run with a stand-in for the worker scope.
import { afterEach, expect, it, vi } from "vitest";
import type { RoadViewReply, RoadViewRequest } from "../../../src/roads/batches";
import { parseRoads } from "../../../src/roads/format";
import { createRoads } from "../../../src/roads/mesh";
import { bumpyField, fixtureBuffer } from "./fixture";

interface Scope {
  onmessage?: (event: { data: RoadViewRequest }) => void;
  postMessage: ReturnType<typeof vi.fn>;
}

/** Loads a fresh copy of the worker module into a scope that records its replies. */
async function startWorker(): Promise<Required<Scope>> {
  const scope: Scope = { postMessage: vi.fn() };
  vi.stubGlobal("self", scope);
  vi.resetModules();
  await import("../../../src/roads/roadViewWorker");
  return scope as Required<Scope>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it("refuses a position before the roads arrive", async () => {
  const scope = await startWorker();
  expect(() => scope.onmessage({ data: { x: 0, z: 0 } })).toThrow("Road view was not initialized.");
  expect(scope.postMessage).not.toHaveBeenCalled();
});

it("builds the view from the roads, then replies with tiles and hands over their buffers", async () => {
  const scope = await startWorker();
  scope.onmessage({ data: { bytes: fixtureBuffer(), field: bumpyField() } });
  expect(scope.postMessage).not.toHaveBeenCalled();

  scope.onmessage({ data: { x: 0, z: 0 } });
  expect(scope.postMessage).toHaveBeenCalledTimes(1);
  const [reply, options] = scope.postMessage.mock.calls[0] as [
    NonNullable<RoadViewReply>,
    { transfer: ArrayBufferLike[] },
  ];
  expect(reply.drop).toEqual([]);
  const batches = reply.add.flatMap((tile) => tile.batches);
  expect(new Set(batches.map((batch) => batch.material))).toEqual(
    new Set(["asphalt", "concrete", "paint", "paving"]),
  );
  const buffers = batches.flatMap((batch) => [
    batch.index.buffer,
    batch.positions.buffer,
    batch.normals.buffer,
    batch.uv.buffer,
    ...(batch.across ? [batch.across.buffer] : []),
  ]);
  expect(batches.filter((batch) => batch.across).length).toBeGreaterThan(0);
  expect(options.transfer).toHaveLength(buffers.length);
  options.transfer.forEach((buffer, i) => expect(buffer).toBe(buffers[i]));
});

it("replies null without buffers while the player stays in the same cell", async () => {
  const scope = await startWorker();
  scope.onmessage({ data: { bytes: fixtureBuffer(), field: bumpyField() } });
  scope.onmessage({ data: { x: 0, z: 0 } });
  scope.onmessage({ data: { x: 1, z: 0 } });
  expect(scope.postMessage).toHaveBeenCalledTimes(2);
  expect(scope.postMessage.mock.calls[1]).toEqual([null, { transfer: [] }]);
});

it("lays a whole file on the ground in one reply, as a yard of a school needs it (REQ-073)", async () => {
  const scope = await startWorker();
  scope.onmessage({ data: { bytes: fixtureBuffer(), field: bumpyField(), whole: true } });
  expect(scope.postMessage).toHaveBeenCalledTimes(1);
  const [reply, { transfer }] = scope.postMessage.mock.calls[0] as [
    NonNullable<RoadViewReply>,
    { transfer: ArrayBufferLike[] },
  ];
  expect(reply.drop).toEqual([]);
  const batches = reply.add.flatMap((tile) => tile.batches);
  expect(batches).toEqual(createRoads(parseRoads(fixtureBuffer()), bumpyField()));
  expect(transfer).toContain(batches[0]?.positions.buffer);
});
