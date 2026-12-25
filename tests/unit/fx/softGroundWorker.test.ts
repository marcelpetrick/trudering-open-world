// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-081: the worker that reads the map of the soft ground, run with a stand-in for its scope.
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => void vi.unstubAllGlobals());

/** Sends one request to a fresh worker, whose pictures are 32 x 32 m of one value. */
async function ask(value: number, ok = true) {
  const postMessage = vi.fn();
  const scope: { onmessage?: (event: { data: unknown }) => void; postMessage: typeof postMessage } =
    { postMessage };
  vi.stubGlobal("self", scope);
  vi.stubGlobal("fetch", () => Promise.resolve({ ok, status: 404, blob: () => "file" }));
  vi.stubGlobal("createImageBitmap", () =>
    Promise.resolve({ width: 32, height: 32, close: () => undefined }),
  );
  class Offscreen {
    getContext() {
      return {
        drawImage: () => undefined,
        getImageData: (_x: number, _y: number, width: number, height: number) => ({
          data: new Uint8ClampedArray(width * height * 4).fill(value),
        }),
      };
    }
  }
  vi.stubGlobal("OffscreenCanvas", Offscreen);
  vi.resetModules();
  await import("../../../src/fx/softGroundWorker");
  scope.onmessage?.({ data: { classesUrl: "a", photoUrl: "b", width: 32, height: 32 } });
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledOnce());
  return postMessage.mock.calls[0] as [Uint8Array | undefined, unknown];
}

test("it answers with one bit for each square metre and hands the memory over", async () => {
  // Class 2 is forest, which is soft.
  const [bits, options] = await ask(2);
  expect(bits).toEqual(new Uint8Array(128).fill(255));
  expect(options).toEqual({ transfer: [bits?.buffer] });
});

test("it answers with nothing when a file is missing; then the page tries it and says so", async () => {
  expect(await ask(2, false)).toEqual([undefined]);
});
