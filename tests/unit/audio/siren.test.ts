// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  createSiren,
  SIREN_FAR,
  SIREN_LEVEL,
  SIREN_NEAR,
  sirenGain,
  sirenHz,
} from "../../../src/audio/siren";

describe("the two tones of the siren (REQ-051)", () => {
  it("changes between 440 and 585 Hz every 0.75 s", () => {
    expect([0, 0.74, 0.75, 1.49, 1.5, 2.25].map(sirenHz)).toEqual([440, 440, 585, 585, 440, 585]);
  });

  it("starts with the low tone for a bad time", () => {
    expect(sirenHz(Number.NaN)).toBe(440);
    expect(sirenHz(-1)).toBe(440);
  });
});

describe("the level of the siren (REQ-051)", () => {
  it("is full up to 25 m and falls to silence at 400 m", () => {
    expect([SIREN_NEAR, SIREN_FAR]).toEqual([25, 400]);
    expect(sirenGain(0)).toBe(1);
    expect(sirenGain(25)).toBe(1);
    expect(sirenGain(100)).toBeCloseTo((0.25 - 0.0625) / (1 - 0.0625), 9);
    expect(sirenGain(100)).toBeGreaterThan(sirenGain(150));
    expect(sirenGain(399)).toBeGreaterThan(0);
    expect(sirenGain(400)).toBe(0);
    expect(sirenGain(1000)).toBe(0);
  });

  it("is silent without a police car or with a bad distance", () => {
    expect(sirenGain(undefined)).toBe(0);
    expect(sirenGain(Number.NaN)).toBe(0);
  });
});

/** A context that records its nodes, in place of Web Audio. */
function fakeContext() {
  const log: string[] = [];
  const tones: { onended: (() => void) | undefined }[] = [];
  const gains: { value: number }[] = [];
  /** A parameter with the value that a new node has in the browser. */
  const param = (name: string, value: number) => ({
    value,
    setTargetAtTime(value: number, at: number, smooth: number) {
      log.push(`${name} ${value.toFixed(3)} @${at} ~${smooth}`);
    },
  });
  const node = <T extends object>(name: string, extra: T) => ({
    name,
    connect(to: { name: string }) {
      log.push(`${name} -> ${to.name}`);
    },
    disconnect() {
      log.push(`${name} off`);
    },
    ...extra,
  });
  const context = {
    currentTime: 10,
    createGain() {
      const gain = param("level", 1);
      gains.push(gain);
      return node("gain", { gain });
    },
    createBiquadFilter: () =>
      node("filter", { type: "", frequency: param("cut", 350), Q: param("q", 1) }),
    createOscillator() {
      const tone = node("tone", {
        onended: undefined as (() => void) | undefined,
        type: "",
        frequency: param("hz", 440),
        start: () => log.push(`start at level ${gains.at(-1)?.value}`),
        stop: (at: number) => log.push(`stop @${at}`),
      });
      tones.push(tone);
      return tone;
    },
  };
  return { log, tones, context, audio: context as unknown as BaseAudioContext };
}

describe("the siren in the audio graph (REQ-051)", () => {
  const master = { name: "master" } as unknown as AudioNode;

  it("makes no nodes before it is heard", () => {
    const { log, audio } = fakeContext();
    const siren = createSiren(audio, master);
    siren(undefined);
    siren(500);
    expect(log).toEqual([]);
  });

  it("plays into the master volume, so that mute and volume count", () => {
    const { log, audio } = fakeContext();
    createSiren(audio, master)(10);
    expect(log).toEqual([
      "gain -> master",
      "filter -> gain",
      "tone -> filter",
      // A new gain node has the value 1. Without the 0 the siren begins with a click.
      "start at level 0",
      "hz 440.000 @10 ~0.008",
      `level ${SIREN_LEVEL.toFixed(3)} @10 ~0.05`,
    ]);
  });

  it("changes the tone with the audio clock and follows the distance", () => {
    const { log, context, audio } = fakeContext();
    const siren = createSiren(audio, master);
    siren(10);
    log.length = 0;
    context.currentTime = 10.8;
    siren(100);
    expect(log).toEqual([
      "hz 585.000 @10.8 ~0.008",
      `level ${(SIREN_LEVEL * sirenGain(100)).toFixed(3)} @10.8 ~0.05`,
    ]);
  });

  it("fades out, frees its nodes and starts again with the low tone", () => {
    const { log, tones, context, audio } = fakeContext();
    const siren = createSiren(audio, master);
    siren(10);
    log.length = 0;
    context.currentTime = 11;
    siren(undefined);
    expect(log).toEqual(["level 0.000 @11 ~0.05", "stop @11.4"]);
    siren(undefined);
    expect(log).toHaveLength(2);
    // The browser reports the end of the tone.
    tones[0]?.onended?.();
    expect(log.pop()).toBe("gain off");
    siren(10);
    expect(log.slice(2, 7)).toEqual([
      "gain -> master",
      "filter -> gain",
      "tone -> filter",
      "start at level 0",
      "hz 440.000 @11 ~0.008",
    ]);
  });
});
