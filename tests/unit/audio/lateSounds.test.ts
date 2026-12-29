// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-086, REQ-080: the later part of the sound on the real graph of webAudio.ts in a fake audio
// context: what each call plays, a horn that is pressed before the part is there, a part that does not
// load, and the mute.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGameAudio, type GameAudio } from "../../../src/audio/facade";
import { createAudio, type AudioOptions } from "../../../src/audio/webAudio";
import { fakeContext } from "./fakeContext";

/** The server: how often it was asked for the part, and whether it still has it. */
const server = { asked: 0, gone: false };

beforeEach(() => {
  Object.assign(server, { asked: 0, gone: false });
  vi.resetModules();
  vi.doMock("../../../src/audio/lateSounds", async (original) => {
    server.asked++;
    if (server.gone) throw new Error("404");
    return original();
  });
});

function game(options: AudioOptions = {}) {
  const { ctx, created } = fakeContext();
  const warn = vi.fn();
  const audio = createGameAudio(
    () => ({
      ...createAudio(ctx, { ...options, warn }),
      wake: () => undefined,
      suspend: () => undefined,
    }),
    false,
  );
  audio.unlock();
  const before = created.length;
  /** What sounds since the start of the audio: the nodes that were started. */
  const started = () => created.slice(before).filter(({ start }) => start.mock.calls.length > 0);
  const clock = (at: number) => void Object.assign(ctx, { currentTime: at });
  return { audio, created, warn, started, clock, ctx };
}
async function loaded(options?: AudioOptions) {
  const now = game(options);
  await vi.dynamicImportSettled();
  expect([server.asked, now.started()]).toEqual([1, []]);
  return now;
}

describe("the later part of the sound", () => {
  it.each<[name: string, play: (audio: GameAudio) => void, sources: number]>([
    ["REQ-067 the crowd", (audio) => audio.cheer(), 8],
    ["REQ-088 talk", (audio) => audio.shout(1, "talk"), 1],
    ["REQ-088 an afterthought", (audio) => audio.shout(1, "mutter"), 1],
    ["REQ-088 the driver who smokes, without words", (audio) => audio.shout(1, "smoke"), 1],
    ["REQ-088 the lighter", (audio) => audio.lighter(1, true), 2],
    ["REQ-086 the horn", (audio) => audio.ownHorn("tank"), 2],
    ["REQ-086 the bell", (audio) => audio.ownHorn("bicycle"), 3],
    ["REQ-090 the brake of the bus", (audio) => audio.ride("airBrake"), 1],
    ["REQ-096 a balloon", (audio) => audio.burst("drop", 1), 1],
    ["REQ-099 the end of a race", (audio) => audio.race("finish"), 4],
    ["REQ-091 the leaves", (audio) => audio.rustle(1), 1],
  ])("plays %s", async (_, play, sources) => {
    const { audio, started } = await loaded();
    play(audio);
    expect(started()).toHaveLength(sources);
  });

  it("REQ-031 a shout needs no later part", () => {
    const { audio, started } = game();
    audio.shout(1);
    expect(started()).toHaveLength(1);
    audio.shout(0);
    expect(started()).toHaveLength(1);
  });

  it("REQ-067 the engine and the wind go back for the crowd, and nothing else", async () => {
    const { audio, created } = await loaded();
    audio.cheer();
    const calls = (node: (typeof created)[number]) =>
      node.gain.setTargetAtTime.mock.calls as unknown as number[][];
    const ducked = created.filter((node) => calls(node).some(([to]) => to === 0.6));
    expect(ducked).toHaveLength(1);
    const behind = created.filter(({ connect }) =>
      (connect.mock.calls as unknown[][]).some(([to]) => to === ducked[0]),
    );
    // A quiet crowd needs less room.
    audio.cheer(0.5);
    expect(calls(ducked[0] as (typeof created)[number]).map(([to]) => to)).toEqual([
      0.6, 1, 0.8, 1,
    ]);
    // The presence filter at the end of the engine, and the gain of the wind.
    expect(behind.map(({ type }) => type)).toEqual(["peaking", ""]);
  });
});

describe("REQ-088 the recorded line of the driver who smokes", () => {
  const recording = { load: vi.fn(), decode: vi.fn(), buffer: {} as AudioBuffer };

  it("is decoded for this audio, plays once, and ends when it is cut off or muted", async () => {
    const { audio, started, ctx } = await loaded({ smokeLine: recording });
    expect(recording.decode.mock.calls).toEqual([[ctx]]);
    // Who asks for the file is the game, not the sound.
    expect(recording.load).not.toHaveBeenCalled();
    expect(audio.probe()?.smokeLine).toBeUndefined();
    for (const silence of [() => audio.hush(), () => audio.mute(true)]) {
      const before = started().length;
      audio.shout(1, "smoke");
      expect(audio.probe()?.smokeLine).toBe("recording");
      const [line, ...more] = started().slice(before);
      expect([line?.buffer, more]).toEqual([recording.buffer, []]);
      expect(line?.stop).not.toHaveBeenCalled();
      silence();
      expect(line?.stop.mock.calls).toEqual([[expect.closeTo(1.03, 9)]]);
    }
  });

  it("has nothing to cut off before the later part is there", () => {
    const { audio, started } = game({ smokeLine: recording });
    audio.hush();
    expect([audio.probe()?.smokeLine, started()]).toEqual([undefined, []]);
  });
});

describe("REQ-086 a horn that is pressed before it has loaded", () => {
  const ends = ({ started }: ReturnType<typeof game>) =>
    started().map(({ stop }) => (stop.mock.calls.at(-1) as number[] | undefined)?.[0]);

  it("sounds when it is there, as long as the key is held", async () => {
    const now = game();
    now.audio.ownHorn("hatchback");
    now.clock(3);
    await vi.dynamicImportSettled();
    expect(ends(now)).toEqual([expect.closeTo(7.045, 9), expect.closeTo(7.045, 9)]);
    now.audio.ownHorn(undefined);
    expect(ends(now)).toEqual([expect.closeTo(3.225, 9), expect.closeTo(3.225, 9)]);
  });

  it("sounds short after a short press, but not after more than 0.3 s", async () => {
    for (const [arrives, sources] of [
      [1.29, 2],
      [1.31, 0],
    ] as const) {
      vi.resetModules();
      const now = game();
      now.audio.ownHorn("hatchback", 0.5);
      now.audio.ownHorn(undefined);
      now.clock(arrives);
      await vi.dynamicImportSettled();
      expect(ends(now)).toEqual(Array(sources).fill(expect.closeTo(arrives + 0.545, 9)));
    }
  });

  it("stays silent when the sound was muted meanwhile, and without a press", async () => {
    const now = game();
    now.audio.ownHorn(undefined);
    now.audio.ownHorn("hatchback");
    now.audio.mute(true);
    now.audio.mute(false);
    await vi.dynamicImportSettled();
    expect(now.started()).toEqual([]);
  });
});

describe("REQ-086 the starts of each horn, for the tests in the browser", () => {
  it("counts what really sounds, and not a press that nobody hears", async () => {
    const { audio, started } = await loaded();
    const starts = () => audio.probe()?.horns;
    expect(starts()).toEqual({});
    audio.ownHorn("tank");
    audio.ownHorn(undefined);
    audio.ownHorn("tank");
    audio.ownHorn("bicycle");
    const before = starts();
    expect(before).toEqual({ tank: 2, bicycle: 1 });
    expect(started()).toHaveLength(7);
    audio.mute(true);
    audio.ownHorn("tank");
    expect([starts(), audio.stats.ownHorns]).toEqual([before, 4]);
    audio.mute(false);
    audio.ownHorn("bus");
    expect(starts()).toEqual({ tank: 2, bicycle: 1, bus: 1 });
    // A reading of before stays as it was.
    expect(before).toEqual({ tank: 2, bicycle: 1 });
  });

  it("counts a horn that waited for its sound, and none without the part", async () => {
    const { audio } = game();
    audio.ownHorn("hatchback");
    expect(audio.probe()?.horns).toEqual({});
    await vi.dynamicImportSettled();
    expect(audio.probe()?.horns).toEqual({ hatchback: 1 });
  });
});

describe("REQ-080 a later part that does not load", () => {
  it("is silent, tells it once for each try, and the next sound tries again", async () => {
    server.gone = true;
    const { audio, warn, started } = game();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    audio.cheer();
    audio.cheer();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
    expect(server.asked).toBe(2);
    audio.ownHorn("bus");
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(3));
    audio.ownHorn(undefined);
    expect(audio.stats).toMatchObject({ cheers: 2, ownHorns: 1 });
    expect(started()).toEqual([]);

    server.gone = false;
    audio.burst("drop", 1);
    await vi.waitFor(() => expect(server.asked).toBe(4));
    await vi.dynamicImportSettled();
    // What asked for it is over by now. The next one sounds.
    const missed = started().length;
    audio.burst("drop", 1);
    expect(started()).toHaveLength(missed + 1);
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it("is silent without anybody to tell", async () => {
    server.gone = true;
    const { ctx, created } = fakeContext();
    const audio = createAudio(ctx);
    const before = created.length;
    await vi.waitFor(() => expect(server.asked).toBe(1));
    await vi.dynamicImportSettled();
    expect(created).toHaveLength(before);
    audio.mute(true);
    expect(created).toHaveLength(before);
  });
});

describe("the mute ends what goes on", () => {
  it.each<[name: string, silence: (audio: GameAudio, on: boolean) => void]>([
    ["U", (audio, on) => audio.mute(on)],
    ["a hidden page", (audio, on) => audio.setHidden(on)],
    ["the sound switched off", (audio, on) => audio.setOff(on)],
  ])(
    "REQ-086, REQ-067 %s: the held horn and the crowd, and neither comes back",
    async (_, silence) => {
      const { audio, started } = await loaded();
      audio.cheer();
      audio.ownHorn("bus");
      const sources = started();
      expect(sources).toHaveLength(10);
      silence(audio, true);
      const ends = sources.map(({ stop }) => (stop.mock.calls.at(-1) as number[])[0]);
      // The crowd within 60 ms, the horn within 15 ms.
      const crowd = Array.from({ length: 8 }, () => expect.closeTo(1.06, 9) as number);
      const horn = Array.from({ length: 2 }, () => expect.closeTo(1.015, 9) as number);
      expect(ends).toEqual([...crowd, ...horn]);
      silence(audio, false);
      audio.ownHorn(undefined);
      expect(started()).toHaveLength(10);
      audio.ownHorn("bus");
      expect(started()).toHaveLength(12);
    },
  );
});
