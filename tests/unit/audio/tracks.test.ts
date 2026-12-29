// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058: the rattle of the tank tracks.
import { describe, expect, it } from "vitest";
import { trackSpeed } from "../../../src/audio/bridge";
import { createTrackRattle, trackLevel, trackVoice } from "../../../src/audio/tracks";
import { redHatchback, tank } from "../../../src/car/spec";

describe("REQ-058 track voice", () => {
  it("is silent without tracks and while they stand, and full from 60 km/h on", () => {
    expect(trackLevel(undefined)).toBe(0);
    expect(trackLevel(NaN)).toBe(0);
    expect(trackLevel(0.04)).toBe(0);
    expect(trackLevel(0.06)).toBeCloseTo(0.2527, 4);
    expect(trackLevel(-60 / 3.6)).toBe(1);
    expect(trackLevel(40)).toBe(1);
  });
  it("beats once per link, and is brighter and louder at speed", () => {
    expect(trackVoice(9).hz).toBeCloseTo(50, 9);
    expect(trackVoice(0)).toEqual({ hz: 0, bandHz: 700, gain: 0 });
    const full = trackVoice(60 / 3.6);
    expect([full.bandHz, full.gain]).toEqual([1800, 0.16]);
  });
  it("counts the faster track, also when the tank turns on the spot", () => {
    const tyres = { yawRate: -0.5 } as unknown as NonNullable<
      Parameters<typeof trackSpeed>[1]["tyres"]
    >;
    expect(trackSpeed(tank, { speed: 0, tyres })).toBeCloseTo(0.7, 9);
    expect(trackSpeed(tank, { speed: -3 })).toBe(3);
    expect(trackSpeed(redHatchback, { speed: 9 })).toBeUndefined();
  });
});

function fakeContext() {
  const log: string[] = [];
  const gains: { gain: { value: number; calls: number[] } }[] = [];
  const oscillators: { frequency: { calls: number[] }; onended?: () => void }[] = [];
  const param = () => {
    const calls: number[] = [];
    return { value: 0, calls, setTargetAtTime: (value: number) => calls.push(value) };
  };
  const source = () => ({
    type: "",
    loop: false,
    buffer: undefined,
    frequency: param(),
    connect: () => undefined,
    start: () => log.push("start"),
    stop: () => log.push("stop"),
  });
  const ctx = {
    currentTime: 1,
    createOscillator: () => {
      const node = source();
      oscillators.push(node);
      return node;
    },
    createBufferSource: source,
    createGain: () => {
      const node = { gain: param(), connect: () => undefined, disconnect: () => log.push("off") };
      gains.push(node);
      return node;
    },
    createBiquadFilter: () => ({
      type: "",
      frequency: param(),
      Q: param(),
      connect: () => undefined,
    }),
  };
  return { ctx: ctx as unknown as BaseAudioContext, gains, oscillators, log };
}

describe("REQ-058 track rattle in the audio graph", () => {
  it("makes no node on wheels, follows the speed, and stops and frees its nodes", () => {
    const { ctx, gains, oscillators, log } = fakeContext();
    const rattle = createTrackRattle(ctx, {} as AudioNode, {} as AudioBuffer);
    rattle.play(undefined);
    expect(log).toEqual([]);
    rattle.play(4.5);
    rattle.play(9);
    expect(log).toEqual(["start", "start", "start"]);
    const [links, hum] = oscillators;
    expect(links?.frequency.calls).toEqual([25, 50]);
    expect(hum?.frequency.calls).toEqual([12.5, 25]);
    expect(gains[0]?.gain.calls).toEqual([trackVoice(4.5).gain, trackVoice(9).gain]);
    rattle.play(undefined);
    expect(gains[0]?.gain.calls.at(-1)).toBe(0);
    expect(log.slice(3)).toEqual(["stop", "stop", "stop"]);
    links?.onended?.();
    expect(log.at(-1)).toBe("off");
    rattle.play(1);
    expect(oscillators).toHaveLength(4);
  });
});
