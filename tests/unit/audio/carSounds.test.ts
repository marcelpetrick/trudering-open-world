// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-042: the engine loops, the gear lever and the handbrake, from recordings.
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ENGINE_LOOPS,
  HANDBRAKE_FILE,
  LOOP_PAD,
  LOOP_RATE,
  SHIFT_FILES,
  createCarRecordings,
  createEngineLoops,
  createLeverSounds,
  engineTimbre,
  loopGains,
  loopMix,
  type CarBuffers,
} from "../../../src/audio/carSounds";

const car = { idleRpm: 900, redlineRpm: 6800, cylinders: 4 };
const sum = (values: readonly number[]) => values.reduce((all, value) => all + value, 0);

describe("the loop table", () => {
  it("has five engine speeds from idle up", () => {
    expect(ENGINE_LOOPS.map((loop) => Math.round(loop.rpm))).toEqual([933, 1800, 2706, 4040, 5228]);
  });

  it("names the shipped files, each with whole engine cycles and wrapped ends", () => {
    for (const { file, rpm, cycles, seconds } of ENGINE_LOOPS) {
      const length = seconds * LOOP_RATE;
      expect(file).toMatch(/^sounds\/engine-\d+\.wav$/);
      expect(rpm).toBeCloseTo((cycles * 120) / seconds, 9);
      // Whole samples also at 44.1 and 48 kHz, so that the seam stays exact in the browser.
      for (const samples of [length, LOOP_PAD]) expect(Number.isInteger(samples / 160)).toBe(true);
      // The name says the engine speed within 1 %.
      expect(Math.abs(rpm / Number(/\d+/.exec(file)?.[0]) - 1)).toBeLessThan(0.01);
      const bytes = statSync(new URL(`../../../web/public/${file}`, import.meta.url)).size;
      // A WAV header of 44 bytes, then two bytes for each sample.
      expect(bytes).toBe(44 + 2 * (length + 2 * LOOP_PAD));
    }
  });

  it("names four lever sounds and the handbrake", () => {
    expect(SHIFT_FILES).toEqual([1, 2, 3, 4].map((n) => `sounds/gear-shift-${n}.wav`));
    for (const file of [...SHIFT_FILES, HANDBRAKE_FILE]) {
      const head = readFileSync(new URL(`../../../web/public/${file}`, import.meta.url));
      expect(head.subarray(0, 4).toString()).toBe("RIFF");
    }
  });
});

describe("the cross-fade by engine speed", () => {
  it("plays one loop alone near its own speed and outside the table", () => {
    expect(loopGains(300)).toEqual([1, 0, 0, 0, 0]);
    expect(loopGains(933)).toEqual([1, 0, 0, 0, 0]);
    expect(loopGains(1800)).toEqual([0, 1, 0, 0, 0]);
    expect(loopGains(1850)).toEqual([0, 1, 0, 0, 0]);
    expect(loopGains(5228)).toEqual([0, 0, 0, 0, 1]);
    expect(loopGains(9000)).toEqual([0, 0, 0, 0, 1]);
  });

  it("shares two neighbours between their speeds", () => {
    // Half of the way on a logarithmic scale.
    const gains = loopGains(Math.sqrt(1800 * ENGINE_LOOPS[2].rpm));
    expect(gains[1]).toBeCloseTo(0.5 ** 0.7, 9);
    expect(gains[2]).toBeCloseTo(0.5 ** 0.7, 9);
    expect(gains.filter((gain) => gain > 0)).toHaveLength(2);
  });

  it("has no step anywhere, and always a level near 1", () => {
    let before = loopGains(500);
    for (let rpm = 505; rpm <= 7000; rpm += 5) {
      const gains = loopGains(rpm);
      gains.forEach((gain, i) => expect(Math.abs(gain - (before[i] as number))).toBeLessThan(0.08));
      expect(sum(gains)).toBeGreaterThanOrEqual(1);
      expect(sum(gains)).toBeLessThanOrEqual(2 * 0.5 ** 0.7 + 1e-9);
      before = gains;
    }
  });
});

describe("the sound of each vehicle", () => {
  it("is plain for the car, rough for the buggy and deep for the tank", () => {
    expect(engineTimbre(4)).toEqual({ pitch: 1, bright: 1, rough: 0, lever: 1 });
    expect(engineTimbre(2)).toEqual({ pitch: 1, bright: 1.3, rough: 0.6, lever: 1.15 });
    expect(engineTimbre(12)).toEqual({ pitch: 0.8, bright: 0.3, rough: 0.3, lever: 0.7 });
  });
});

describe("the mix of the engine loops", () => {
  it("plays each loop at the rate that gives the wanted engine speed", () => {
    const mix = loopMix(2700, 1, car);
    expect(mix.rates).toEqual(ENGINE_LOOPS.map((loop) => 2700 / loop.rpm));
    expect(mix.gains).toEqual(loopGains(2700));
    expect(mix.rates[1]).toBe(1.5);
    expect(mix.roughDepth).toBe(0);
  });

  it("is louder and brighter under load than when rolling, and grows with the speed", () => {
    const rolling = loopMix(3000, 0, car);
    const pulling = loopMix(3000, 1, car);
    expect(pulling.level / rolling.level).toBeCloseTo(2, 9);
    expect(pulling.cutoffHz).toBeGreaterThan(2.5 * rolling.cutoffHz);
    expect(loopMix(6800, 1, car).level).toBeGreaterThan(pulling.level);
    expect(loopMix(6800, 1, car).cutoffHz).toBeGreaterThan(pulling.cutoffHz);
    expect(loopMix(900, 0, car).level).toBeGreaterThan(0.2);
    // A load outside 0 to 1 counts as its end.
    expect(loopMix(3000, 7, car)).toEqual(pulling);
  });

  it("REQ-098 plays an engine with a timbre of its own", () => {
    const timbre = { pitch: 1.2, bright: 2, rough: 0.4, lever: 1, level: 0.5 };
    const [own, plain] = [loopMix(3000, 1, { ...car, timbre }), loopMix(3000, 1, car)];
    expect(own.rates[0]).toBeCloseTo(1.2 * (plain.rates[0] as number), 9);
    expect(own.cutoffHz).toBeCloseTo(2 * plain.cutoffHz, 9);
    expect([own.roughDepth, own.level / plain.level]).toEqual([0.4, 0.5]);
  });

  it("roughens the buggy at its crankshaft speed, and deepens the tank", () => {
    const buggy = loopMix(3000, 1, { ...car, cylinders: 2 });
    expect([buggy.roughDepth, buggy.roughHz]).toEqual([0.6, 50]);
    const tank = loopMix(2000, 1, { idleRpm: 700, redlineRpm: 2600, cylinders: 12 });
    expect(tank.rates[1]).toBeCloseTo((0.8 * 2000) / 1800, 9);
    expect(tank.gains).toEqual(loopGains(1600));
    expect(tank.cutoffHz).toBeLessThan(loopMix(2000, 1, car).cutoffHz / 2);
  });
});

/** A context that records its nodes, in place of Web Audio. */
function fakeContext() {
  const log: string[] = [];
  const sources: {
    buffer: unknown;
    loop: boolean;
    loopStart: number;
    loopEnd: number;
    playbackRate: { value: number };
    onended?: () => void;
  }[] = [];
  let count = 0;
  const param = (name: string, value: number) => ({
    value,
    setTargetAtTime(next: number, at: number) {
      log.push(`${name} ${next.toFixed(3)} @${at}`);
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
  const source = <T extends object>(name: string, extra: T) =>
    node(name, {
      start: (at: number, offset = 0) => log.push(`${name} start @${at} from ${offset}`),
      stop: (at: number) => log.push(`${name} stop @${at.toFixed(1)}`),
      ...extra,
    });
  const context = {
    currentTime: 10,
    createGain: () => {
      const name = `gain${++count}`;
      return node(name, { gain: param(name, 1) });
    },
    createBiquadFilter: () =>
      node("filter", { type: "", frequency: param("cutoff", 350), Q: param("q", 1) }),
    createOscillator: () => source("lfo", { type: "", frequency: param("lfoHz", 440) }),
    createBufferSource: () => {
      const made = source(`loop${sources.length}`, {
        buffer: undefined,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: param(`rate${sources.length}`, 1),
      });
      sources.push(made);
      return made;
    },
  };
  return { log, sources, context, audio: context as unknown as BaseAudioContext };
}

const output = { name: "engine" } as unknown as AudioNode;
const buffers = {
  loops: ENGINE_LOOPS.map((_, i) => ({ name: `loop buffer ${i}` })),
  shifts: SHIFT_FILES.map((_, i) => ({ name: `lever ${i}` })),
  handbrake: { name: "brake" },
} as unknown as CarBuffers;

describe("the engine loops in the audio graph", () => {
  it("starts every loop at once inside its wrapped part, at rates that keep them in step", () => {
    const { log, sources, audio } = fakeContext();
    const loops = createEngineLoops(audio, output);
    expect(loops.playing).toBe(false);
    loops.play(loopMix(1800, 1, car), buffers);
    expect(loops.playing).toBe(true);
    expect(sources).toHaveLength(5);
    sources.forEach((made, i) => {
      const loop = ENGINE_LOOPS[i] as (typeof ENGINE_LOOPS)[number];
      expect(made.buffer).toBe(buffers.loops[i]);
      expect(made.loop).toBe(true);
      expect(made.loopStart).toBe(LOOP_PAD / LOOP_RATE);
      expect(made.loopEnd).toBe(LOOP_PAD / LOOP_RATE + loop.seconds);
      expect(made.playbackRate.value).toBe(1800 / loop.rpm);
      expect(log).toContain(`loop${i} start @10 from ${LOOP_PAD / LOOP_RATE}`);
    });
    expect(log).toContain("lfo start @10 from 0");
  });

  it("follows the engine with rates, levels and the filter, without new nodes", () => {
    const { log, sources, context, audio } = fakeContext();
    const loops = createEngineLoops(audio, output);
    loops.play(loopMix(1800, 0, car), buffers);
    log.length = 0;
    context.currentTime = 11;
    const mix = loopMix(2700, 1, car);
    loops.play(mix, buffers);
    expect(sources).toHaveLength(5);
    mix.rates.forEach((rate, i) => expect(log).toContain(`rate${i} ${rate.toFixed(3)} @11`));
    expect(log).toContain(`cutoff ${mix.cutoffHz.toFixed(3)} @11`);
    expect(log.some((line) => line.includes(`${mix.level.toFixed(3)} @11`))).toBe(true);
  });

  it("fades out, stops and frees its nodes, and starts anew the next time", () => {
    const { log, sources, context, audio } = fakeContext();
    const loops = createEngineLoops(audio, output);
    loops.stop();
    expect(log).toEqual([]);
    loops.play(loopMix(900, 0, car), buffers);
    log.length = 0;
    context.currentTime = 20;
    loops.stop();
    expect(loops.playing).toBe(false);
    expect(log.filter((line) => line.includes("stop @22.8"))).toHaveLength(6);
    expect(log.some((line) => line.endsWith(" 0.000 @20"))).toBe(true);
    log.length = 0;
    sources[0]?.onended?.();
    expect(log.some((line) => line.endsWith(" off"))).toBe(true);
    loops.play(loopMix(900, 0, car), buffers);
    expect(sources).toHaveLength(10);
  });
});

describe("the lever sounds", () => {
  it("plays one of four shifts, never the same one twice in a row", () => {
    const { sources, log, audio } = fakeContext();
    const lever = createLeverSounds(audio, output, () => 0.5);
    for (let i = 0; i < 3; i++) lever.shift(buffers, 1);
    expect(sources.map((made) => made.buffer)).toEqual([2, 1, 2].map((i) => buffers.shifts[i]));
    expect(log).toContain("loop0 start @10 from 0");
    expect(log).toContain("loop0 -> gain1");
    sources[0]?.onended?.();
    expect(log.at(-1)).toBe("gain1 off");
  });

  it("pitches the lever with the vehicle, and plays the handbrake", () => {
    const { sources, audio } = fakeContext();
    const lever = createLeverSounds(audio, output, () => 0);
    lever.shift(buffers, 0.7);
    lever.handbrake(buffers);
    expect(sources.map((made) => made.playbackRate.value)).toEqual([0.7, 1]);
    expect(sources[1]?.buffer).toBe(buffers.handbrake);
  });
});

describe("loading the recordings", () => {
  const settled = () => new Promise((done) => setTimeout(done));
  const decoder = {
    decodeAudioData: (data: ArrayBuffer) =>
      Promise.resolve({ bytes: data.byteLength } as unknown as AudioBuffer),
  } as unknown as BaseAudioContext;
  const files = [...ENGINE_LOOPS.map((loop) => loop.file), ...SHIFT_FILES, HANDBRAKE_FILE];

  it("fetches every file once the game asks, and is ready when all are decoded", async () => {
    const asked: string[] = [];
    const recordings = createCarRecordings((file) => {
      asked.push(file);
      return Promise.resolve(new ArrayBuffer(asked.length));
    });
    expect(asked).toEqual([]);
    recordings.decode(decoder);
    await settled();
    expect(recordings.buffers).toBeUndefined();
    recordings.load();
    expect(asked).toEqual(files);
    await settled();
    expect(recordings.buffers).toEqual({
      loops: [1, 2, 3, 4, 5].map((bytes) => ({ bytes })),
      shifts: [6, 7, 8, 9].map((bytes) => ({ bytes })),
      handbrake: { bytes: 10 },
    });
    expect(recordings.buffers).toBe(recordings.buffers);
  });

  it("stays with the generated sound when one file is missing", async () => {
    const recordings = createCarRecordings((file) =>
      file === HANDBRAKE_FILE
        ? Promise.reject(new Error("HTTP 404"))
        : Promise.resolve(new ArrayBuffer(1)),
    );
    recordings.load();
    recordings.decode(decoder);
    await settled();
    expect(recordings.buffers).toBeUndefined();
  });
});
