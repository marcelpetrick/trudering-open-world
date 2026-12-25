// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: up to two pictures are on their way to the screen, never more, and nothing leaks.
import { describe, expect, it } from "vitest";
import { createFramesInFlight, type SyncContext } from "../../../src/look/framesInFlight";

/** A graphics card that finishes a picture only when the test says so. */
function card() {
  const made: { done: boolean; deleted: boolean; gone: boolean }[] = [];
  let lost = false;
  const gl: SyncContext = {
    SYNC_GPU_COMMANDS_COMPLETE: 37143,
    SYNC_STATUS: 37140,
    UNSIGNALED: 37144,
    fenceSync() {
      if (lost) return null;
      made.push({ done: false, deleted: false, gone: false });
      return made.at(-1) as unknown as WebGLSync;
    },
    getSyncParameter: (sync) => {
      const { done, gone } = sync as unknown as { done: boolean; gone: boolean };
      return lost || gone ? null : done ? 37145 : 37144;
    },
    deleteSync(sync) {
      (sync as unknown as { deleted: boolean }).deleted = true;
    },
    isContextLost: () => lost,
  };
  return {
    gl,
    finish: (index: number) => {
      const fence = made[index];
      if (fence) fence.done = true;
    },
    lose: () => {
      lost = true;
      // A restored context does not know the fences of the time before.
      for (const fence of made) fence.gone = true;
    },
    restore: () => {
      lost = false;
    },
    alive: () => made.filter(({ deleted }) => !deleted).length,
  };
}

/** Pictures in flight on a card that has drawn its first picture in `ms`; that took fence 0. */
function warm(ms = 10) {
  const it = card();
  const frames = createFramesInFlight(it.gl);
  frames.sent(0);
  it.finish(0);
  frames.full(ms);
  return { ...it, frames };
}

describe("pictures in flight (REQ-073)", () => {
  it("lets the first picture finish alone, so the page is ready when it shows", () => {
    const { gl, finish } = card();
    const frames = createFramesInFlight(gl);
    expect(frames.full(0)).toBe(false);
    frames.sent(0);
    expect(frames.full(16)).toBe(true);
    finish(0);
    expect(frames.full(33)).toBe(false);
  });

  it("then starts a second picture while the card draws one, but no third", () => {
    const { frames } = warm();
    frames.sent(16);
    expect(frames.full(33)).toBe(false);
    frames.sent(33);
    expect(frames.full(50)).toBe(true);
  });

  it("has room again as soon as the oldest picture is done, and frees its fence", () => {
    const { frames, finish, alive } = warm();
    frames.sent(16);
    frames.sent(33);
    finish(1);
    expect(frames.full(50)).toBe(false);
    expect(alive()).toBe(1);
    frames.sent(50);
    expect(frames.full(66)).toBe(true);
    finish(2);
    finish(3);
    expect(frames.full(83)).toBe(false);
    expect(alive()).toBe(0);
  });

  it.each([
    [70, false],
    [71, true],
  ])("after a picture of %i ms, a second one has to wait: %s", (ms, waits) => {
    const { frames } = warm(ms);
    frames.sent(100);
    expect(frames.full(116)).toBe(waits);
  });

  it("goes on when the context was lost and restored between two pictures (REQ-080)", () => {
    const { frames, lose, restore } = warm();
    frames.sent(16);
    frames.sent(33);
    lose();
    restore();
    expect(frames.full(5000)).toBe(false);
  });

  it("does not wait for pictures that a lost graphics context has taken along (REQ-080)", () => {
    const { frames, lose, restore } = warm();
    frames.sent(16);
    frames.sent(33);
    expect(frames.full(50)).toBe(true);
    lose();
    expect(frames.full(66)).toBe(false);
    frames.sent(66);
    restore();
    expect(frames.full(83)).toBe(false);
  });
});
