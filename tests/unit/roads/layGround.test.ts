// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: a whole ground from the road worker, with a stand-in for the worker.
import { afterEach, expect, it, vi } from "vitest";
import { layGround } from "../../../src/roads/layGround";
import { bumpyField, fixtureBuffer } from "./fixture";

class StandIn {
  static made: StandIn[] = [];
  onmessage?: (event: { data: unknown }) => void;
  onerror?: (event: { message?: string }) => void;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    StandIn.made.push(this);
  }
}

function start() {
  StandIn.made = [];
  vi.stubGlobal("Worker", StandIn);
  const bytes = fixtureBuffer();
  const field = bumpyField();
  const laid = layGround(bytes, field);
  const [worker] = StandIn.made;
  if (!worker) throw new Error("No worker started");
  return { bytes, field, laid, worker };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it("gives the file to a worker of its own, and ends it with the reply", async () => {
  const { bytes, field, laid, worker } = start();
  expect(worker.postMessage.mock.calls).toEqual([[{ bytes, field, whole: true }, [bytes]]]);
  expect(worker.terminate).not.toHaveBeenCalled();
  const batches = [{ material: "sand" }, { material: "court" }];
  worker.onmessage?.({ data: { add: [{ key: "whole", batches }], drop: [] } });
  await expect(laid).resolves.toEqual(batches);
  expect(worker.terminate).toHaveBeenCalledTimes(1);
});

it.each([
  ["Bad magic", "Bad magic"],
  [undefined, "the worker did not start"],
])("says why the worker stopped, and ends it (%s)", async (message, reason) => {
  const { laid, worker } = start();
  worker.onerror?.({ ...(message && { message }) });
  await expect(laid).rejects.toThrow(reason);
  expect(worker.terminate).toHaveBeenCalledTimes(1);
});
