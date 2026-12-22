// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  createSiren,
  createSirenRecording,
  RECORDING_LEVEL,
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
    // The recording is quieter than the generated tones, so it gets a higher level.
    expect([SIREN_LEVEL, RECORDING_LEVEL]).toEqual([0.2, 0.5]);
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
  const loops: { buffer: unknown; loop: boolean }[] = [];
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
    createBufferSource() {
      const loop = node("loop", {
        onended: undefined as (() => void) | undefined,
        buffer: undefined,
        loop: false,
        start: () => log.push(`start at level ${gains.at(-1)?.value}`),
        stop: (at: number) => log.push(`stop @${at}`),
      });
      loops.push(loop);
      return loop;
    },
  };
  return { log, tones, loops, context, audio: context as unknown as BaseAudioContext };
}

describe("the siren in the audio graph (REQ-051)", () => {
  const master = { name: "master" } as unknown as AudioNode;

  it("makes no nodes before it is heard", () => {
    const { log, audio } = fakeContext();
    const siren = createSiren(audio, master);
    siren.play(undefined);
    siren.play(500);
    expect(log).toEqual([]);
  });

  it("plays into the master volume, so that mute and volume count", () => {
    const { log, audio } = fakeContext();
    createSiren(audio, master).play(10);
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
    siren.play(10);
    log.length = 0;
    context.currentTime = 10.8;
    siren.play(100);
    expect(log).toEqual([
      "hz 585.000 @10.8 ~0.008",
      `level ${(SIREN_LEVEL * sirenGain(100)).toFixed(3)} @10.8 ~0.05`,
    ]);
  });

  it("fades out, frees its nodes and starts again with the low tone", () => {
    const { log, tones, context, audio } = fakeContext();
    const siren = createSiren(audio, master);
    siren.play(10);
    log.length = 0;
    context.currentTime = 11;
    siren.play(undefined);
    expect(log).toEqual(["level 0.000 @11 ~0.05", "stop @11.4"]);
    siren.play(undefined);
    expect(log).toHaveLength(2);
    // The browser reports the end of the tone.
    tones[0]?.onended?.();
    expect(log.pop()).toBe("gain off");
    siren.play(10);
    expect(log.slice(2, 7)).toEqual([
      "gain -> master",
      "filter -> gain",
      "tone -> filter",
      "start at level 0",
      "hz 440.000 @11 ~0.008",
    ]);
  });
});

describe("the recorded siren (REQ-051)", () => {
  const master = { name: "master" } as unknown as AudioNode;
  const buffer = { name: "decoded" } as unknown as AudioBuffer;

  it("loops the recording at its own level with the same fall over the distance", () => {
    const { log, loops, context, audio } = fakeContext();
    const siren = createSiren(audio, master, { buffer });
    expect(siren.voice).toBeUndefined();
    siren.play(10);
    expect(siren.voice).toBe("recording");
    expect(loops).toMatchObject([{ buffer, loop: true }]);
    expect(log).toEqual([
      "gain -> master",
      "loop -> gain",
      "start at level 0",
      `level ${RECORDING_LEVEL.toFixed(3)} @10 ~0.05`,
    ]);
    log.length = 0;
    context.currentTime = 10.8;
    siren.play(100);
    expect(log).toEqual([`level ${(RECORDING_LEVEL * sirenGain(100)).toFixed(3)} @10.8 ~0.05`]);
  });

  it("fades out and frees its nodes like the generated siren", () => {
    const { log, loops, audio } = fakeContext();
    const siren = createSiren(audio, master, { buffer });
    siren.play(10);
    log.length = 0;
    siren.play(undefined);
    expect(siren.voice).toBeUndefined();
    expect(log).toEqual(["level 0.000 @10 ~0.05", "stop @10.4"]);
    (loops[0] as unknown as { onended: () => void }).onended();
    expect(log.pop()).toBe("gain off");
  });

  it("keeps the generated siren of a running chase and takes the recording for the next one", () => {
    const { audio } = fakeContext();
    const recording: { buffer: AudioBuffer | undefined } = { buffer: undefined };
    const siren = createSiren(audio, master, recording);
    siren.play(10);
    expect(siren.voice).toBe("generated");
    recording.buffer = buffer;
    siren.play(20);
    expect(siren.voice).toBe("generated");
    siren.play(undefined);
    siren.play(10);
    expect(siren.voice).toBe("recording");
  });
});

describe("loading the recording (REQ-051)", () => {
  const bytes = new ArrayBuffer(8);
  const buffer = { name: "decoded" } as unknown as AudioBuffer;
  const settled = () => new Promise((done) => setTimeout(done));
  const contextThat = (decode: (data: ArrayBuffer) => Promise<AudioBuffer>) =>
    ({ decodeAudioData: decode }) as unknown as BaseAudioContext;
  const good = (data: ArrayBuffer) =>
    data === bytes ? Promise.resolve(buffer) : Promise.reject(new Error("other data"));

  it("is ready when the file comes before the sound starts, and the other way round", async () => {
    for (const order of ["file first", "sound first"]) {
      let fetched = 0;
      const recording = createSirenRecording(() => {
        fetched++;
        return Promise.resolve(bytes);
      });
      const parts = [() => recording.load(), () => recording.decode(contextThat(good))];
      if (order === "sound first") parts.reverse();
      expect(fetched, order).toBe(0);
      for (const part of parts) {
        expect(recording.buffer, order).toBeUndefined();
        part();
        await settled();
      }
      expect(recording.buffer, order).toBe(buffer);
      expect(fetched, order).toBe(1);
    }
  });

  it("stays without a recording when the file does not load, also before the sound starts", async () => {
    let decoded = 0;
    const recording = createSirenRecording(() => Promise.reject(new Error("HTTP 404")));
    // An unhandled rejection here fails the test run.
    recording.load();
    await settled();
    recording.decode(
      contextThat((data) => {
        decoded++;
        return good(data);
      }),
    );
    await settled();
    expect([recording.buffer, decoded]).toEqual([undefined, 0]);
  });

  it("stays without a recording when the browser cannot decode it", async () => {
    const recording = createSirenRecording(() => Promise.resolve(bytes));
    recording.load();
    recording.decode(contextThat(() => Promise.reject(new Error("EncodingError"))));
    await settled();
    expect(recording.buffer).toBeUndefined();
  });
});
