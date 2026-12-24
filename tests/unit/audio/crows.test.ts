// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-070: the audio graph of the crows, with and without the recordings.
import { describe, expect, it } from "vitest";
import { CALL_PLACES, type CrowVoice } from "../../../src/audio/crowCalls";
import { createCrowSounds, MOST_VOICES } from "../../../src/audio/crows";
import { fakeContext } from "./fakeContext";

const CAW: CrowVoice = { kind: "call", place: 1, rate: 1.1, gain: 0.5, pan: -0.4 };
const files = { calls: { buffer: {} as AudioBuffer }, flock: { buffer: {} as AudioBuffer } };

describe("the crows in the audio graph (REQ-070)", () => {
  it("play a call as its cut of the recording, from its side, into the master volume", () => {
    const { ctx, created } = fakeContext();
    const crows = createCrowSounds(ctx, ctx.destination, files);
    crows.play({ calls: [CAW], level: 0 });
    expect(created).toHaveLength(3);
    const [level, side, source] = created;
    expect(level?.gain.value).toBeCloseTo(0.225, 9);
    expect(side?.pan.value).toBe(-0.4);
    expect(side?.connect).toHaveBeenCalledWith(ctx.destination);
    expect(source?.buffer).toBe(files.calls.buffer);
    expect(source?.playbackRate.value).toBe(1.1);
    expect(source?.start).toHaveBeenCalledExactlyOnceWith(1, ...(CALL_PLACES[1] ?? []));
    source?.onended?.();
    expect(side?.disconnect).toHaveBeenCalledTimes(1);
  });

  it("play a generated caw without the recording, and no background", () => {
    const { ctx, created } = fakeContext();
    const crows = createCrowSounds(ctx, ctx.destination);
    crows.play({ calls: [CAW], level: 1 });
    const buzz = created.find(({ type }) => type === "sawtooth");
    const rough = created.find(({ type }) => type === "square");
    expect(buzz?.frequency.setValueAtTime).toHaveBeenCalledWith(expect.closeTo(473, 6), 1);
    const end = 1 + 0.42 / 1.1;
    expect(buzz?.frequency.linearRampToValueAtTime).toHaveBeenCalledWith(
      expect.closeTo(363, 6),
      expect.closeTo(end, 9),
    );
    for (const source of [buzz, rough]) {
      expect(source?.start).toHaveBeenCalledExactlyOnceWith(1);
      expect(source?.stop).toHaveBeenCalledExactlyOnceWith(expect.closeTo(end, 9));
    }
    expect(created.some(({ loop }) => loop)).toBe(false);
    buzz?.onended?.();
    expect(created[1]?.disconnect).toHaveBeenCalledTimes(1);
  });

  it("are never more than a few at a time", () => {
    const { ctx, created } = fakeContext();
    const crows = createCrowSounds(ctx, ctx.destination, files);
    const sources = () => created.filter(({ start }) => start.mock.calls.length > 0);
    crows.play({ calls: Array.from({ length: MOST_VOICES + 3 }, () => CAW), level: 0 });
    expect(sources()).toHaveLength(MOST_VOICES);
    sources()[0]?.onended?.();
    crows.play({ calls: [CAW, CAW], level: 0 });
    expect(sources()).toHaveLength(MOST_VOICES + 1);
  });

  it("have a quiet flock behind them that fades in, follows its level and fades out", () => {
    const { ctx, created } = fakeContext();
    const crows = createCrowSounds(ctx, ctx.destination, files);
    crows.play(undefined);
    expect(created).toHaveLength(0);
    crows.play({ calls: [], level: 1 });
    crows.play({ calls: [], level: 0.5 });
    expect(created).toHaveLength(2);
    const [level, source] = created;
    expect(source).toMatchObject({ loop: true, buffer: files.flock.buffer });
    expect(source?.start).toHaveBeenCalledTimes(1);
    expect(level?.gain.setTargetAtTime.mock.calls).toEqual([
      [0.12, 1, 0.4],
      [0.06, 1, 0.4],
    ]);
    crows.play(undefined);
    crows.play(undefined);
    expect(level?.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 1, 0.4);
    expect(source?.stop).toHaveBeenCalledExactlyOnceWith(expect.closeTo(4.2, 9));
    source?.onended?.();
    expect(level?.disconnect).toHaveBeenCalledTimes(1);
    // The player comes back.
    crows.play({ calls: [], level: 1 });
    expect(created).toHaveLength(4);
  });
});
