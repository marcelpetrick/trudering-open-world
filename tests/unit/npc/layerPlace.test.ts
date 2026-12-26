// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073, REQ-080: the people and the traffic come into the scene, also after a restart.
import { Group, Scene, type Object3D } from "three";
import { expect, it, vi } from "vitest";
import { unlessLost } from "../../../src/look/rehearsal";
import { createLayerPlace, MOST_WAIT } from "../../../src/npc/layerPlace";

const layer = () => ({ object3d: new Group(), dispose: vi.fn() });
const settle = () => new Promise((done) => setTimeout(done, 0));

/** A scene whose first layer has broken, and the shaders of the next ones, which the test ends. */
function restarted() {
  const scene = new Scene();
  const builds: { ready: () => void; fail: (error: Error) => void }[] = [];
  const build = vi.fn<(group: Object3D) => Promise<unknown>>(
    () => new Promise<void>((ready, fail) => builds.push({ ready, fail })),
  );
  const place = createLayerPlace(scene, build);
  const first = layer();
  place.put(first);
  return { scene, builds, build, place, first };
}

it("puts the first layer in at once, as the start builds the shaders of the whole scene", () => {
  const { scene, build, first } = restarted();
  expect(scene.children).toEqual([first.object3d]);
  expect(build).not.toHaveBeenCalled();
});

it("puts a new layer in when its shaders are built, and frees the old one", async () => {
  const { scene, builds, build, place, first } = restarted();
  place.clear();
  expect(scene.children).toEqual([]);
  expect(first.dispose).toHaveBeenCalledOnce();
  const next = layer();
  place.put(next);
  await settle();
  expect(build).toHaveBeenCalledExactlyOnceWith(next.object3d);
  expect(scene.children).toEqual([]);
  builds[0]?.ready();
  await settle();
  expect(scene.children).toEqual([next.object3d]);
  expect(next.dispose).not.toHaveBeenCalled();
});

it("puts it in also when its shaders do not build", async () => {
  const { scene, builds, place } = restarted();
  place.clear();
  const next = layer();
  place.put(next);
  builds[0]?.fail(new Error("no shader"));
  await settle();
  expect(scene.children).toEqual([next.object3d]);
});

it("does not leave people unseen for longer than a second when the shaders take long", async () => {
  vi.useFakeTimers();
  try {
    const { scene, place, builds } = restarted();
    place.clear();
    const next = layer();
    place.put(next);
    await vi.advanceTimersByTimeAsync(MOST_WAIT - 1);
    expect(scene.children).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(scene.children).toEqual([next.object3d]);
    expect(MOST_WAIT).toBeLessThanOrEqual(1000);
    // Too late to matter, also when it fails.
    builds[0]?.fail(new Error("no shader"));
    await vi.advanceTimersByTimeAsync(0);
    expect(scene.children).toEqual([next.object3d]);
  } finally {
    vi.useRealTimers();
  }
});

it("leaves one layer after a second restart in the meantime", async () => {
  const { scene, builds, place } = restarted();
  const [second, third] = [layer(), layer()];
  place.clear();
  place.put(second);
  place.clear();
  expect(second.dispose).toHaveBeenCalledOnce();
  place.put(third);
  builds[1]?.ready();
  await settle();
  expect(scene.children).toEqual([third.object3d]);
  builds[0]?.ready();
  await settle();
  expect(scene.children).toEqual([third.object3d]);
});

it("stays empty when the part goes off for good in the meantime", async () => {
  const { scene, builds, place } = restarted();
  const last = layer();
  place.clear();
  place.put(last);
  place.clear();
  place.clear();
  expect(last.dispose).toHaveBeenCalledOnce();
  builds[0]?.ready();
  await settle();
  expect(scene.children).toEqual([]);
});

it.each<[name: string, lost: boolean[], compile: () => Promise<unknown>]>([
  [
    "three.js throws",
    [false],
    () => {
      throw new Error("no program");
    },
  ],
  ["the context goes away meanwhile", [false, true], () => new Promise(() => undefined)],
  ["the context is away", [true], () => new Promise(() => undefined)],
])("comes in with the wait of main.ts when %s", async (_, lost, compile) => {
  const scene = new Scene();
  const gl = { isContextLost: () => (lost.length > 1 ? lost.shift() : lost[0]) as boolean };
  const place = createLayerPlace(scene, () => unlessLost(gl, compile));
  place.put(layer());
  place.clear();
  const next = layer();
  place.put(next);
  await vi.waitFor(() => expect(scene.children).toEqual([next.object3d]));
});
