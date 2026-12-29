// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-042: the engine loops, the gear lever and the handbrake, from recordings.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  HANDBRAKE_FILE,
  LOOP_PAD,
  SHIFT_FILES,
  createCarRecordings,
  createEngineLoops,
  createLeverSounds,
  loopGains,
  loopMix,
  type EngineBuffers,
  type LeverBuffers,
} from "../../../src/audio/carSounds";
import type { RecordedKind } from "../../../src/audio/engine";
import { LOOP_RATE, RECORDED } from "../../../src/audio/engineKinds";

const car = { idleRpm: 900, redlineRpm: 6800, cylinders: 4 };
const LOOPS = RECORDED.compact.loops;
const sum = (values: readonly number[]) => values.reduce((all, value) => all + value, 0);
const speeds = [933, 1800, 2700, 4040, 5230].map((rpm) => ({ rpm }));

it("names four lever sounds and the handbrake", () => {
  expect(SHIFT_FILES).toEqual([1, 2, 3, 4].map((n) => `sounds/gear-shift-${n}.wav`));
  for (const file of [...SHIFT_FILES, HANDBRAKE_FILE]) {
    const head = readFileSync(new URL(`../../../web/public/${file}`, import.meta.url));
    expect(head.subarray(0, 4).toString()).toBe("RIFF");
  }
});

describe("the cross-fade by engine speed", () => {
  it("plays one loop alone near its own speed and outside the table", () => {
    expect(loopGains(300, speeds)).toEqual([1, 0, 0, 0, 0]);
    expect(loopGains(933, speeds)).toEqual([1, 0, 0, 0, 0]);
    expect(loopGains(1800, speeds)).toEqual([0, 1, 0, 0, 0]);
    expect(loopGains(1850, speeds)).toEqual([0, 1, 0, 0, 0]);
    expect(loopGains(5230, speeds)).toEqual([0, 0, 0, 0, 1]);
    expect(loopGains(9000, speeds)).toEqual([0, 0, 0, 0, 1]);
  });

  it("shares two neighbours between their speeds", () => {
    // Half of the way on a logarithmic scale.
    const gains = loopGains(Math.sqrt(1800 * 2700), speeds);
    expect(gains[1]).toBeCloseTo(0.5 ** 0.7, 9);
    expect(gains[2]).toBeCloseTo(0.5 ** 0.7, 9);
    expect(gains.filter((gain) => gain > 0)).toHaveLength(2);
  });

  it.each(Object.entries(RECORDED))(
    "has no step anywhere, and always a level near 1: %s",
    (_, { loops }) => {
      let before = loopGains(500, loops);
      for (let rpm = 505; rpm <= 8000; rpm += 5) {
        const gains = loopGains(rpm, loops);
        gains.forEach((gain, i) =>
          expect(Math.abs(gain - (before[i] as number))).toBeLessThan(0.09),
        );
        expect(sum(gains)).toBeGreaterThanOrEqual(1);
        expect(sum(gains)).toBeLessThanOrEqual(2 * 0.5 ** 0.7 + 1e-9);
        before = gains;
      }
    },
  );
});

describe("the mix of the engine loops", () => {
  it("plays each loop at the rate that gives the wanted engine speed", () => {
    const mix = loopMix(2700, 1, car);
    expect(mix.kind).toBe("compact");
    expect(mix.rates).toEqual(LOOPS.map((loop) => 2700 / loop.rpm));
    expect(mix.gains).toEqual(loopGains(2700, LOOPS));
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

  it("REQ-042 plays the engine of its kind, and that of the red car until its files are there", () => {
    const timbre = { kind: "diesel", pitch: 1, bright: 1, rough: 0, lever: 1 } as const;
    const van = { ...car, timbre };
    const { loops } = RECORDED.diesel;
    // The redline of the game is 4,500 rpm of the diesel.
    const own = loopMix(6800, 1, van);
    expect(own.kind).toBe("diesel");
    expect(own.rates.map((rate, i) => rate * (loops[i]?.rpm ?? 0))).toEqual(
      loops.map(() => expect.closeTo(4500, 6) as number),
    );
    expect(own.gains).toEqual([0, 0, 0, 1]);
    const meanwhile = loopMix(6800, 1, van, "compact");
    expect([meanwhile.kind, meanwhile.rates]).toEqual(["compact", loopMix(6800, 1, car).rates]);
    // An electric motor has no loops; a mix for it is that of the red car, and nobody plays it.
    const electric = { ...car, timbre: { ...timbre, kind: "electric" } } as const;
    expect(loopMix(3000, 1, electric).kind).toBe("compact");
  });

  it("roughens the buggy at its crankshaft speed, and gives the tank the big diesel", () => {
    const buggy = loopMix(3000, 1, { ...car, cylinders: 2 });
    expect([buggy.kind, buggy.roughDepth, buggy.roughHz]).toEqual(["compact", 0.6, 50]);
    const tank = loopMix(700, 1, { idleRpm: 700, redlineRpm: 2600, cylinders: 12 });
    expect(tank.kind).toBe("bus");
    // Idle, a fifth lower than the bus.
    expect(tank.rates[0]).toBeCloseTo((0.8 * 690) / (RECORDED.bus.loops[0]?.rpm ?? 0), 9);
    expect(tank.cutoffHz).toBeCloseTo(0.6 * loopMix(900, 1, car).cutoffHz, 6);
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
const engine = (kind: RecordedKind) =>
  ({
    kind,
    loops: RECORDED[kind].loops.map((_, i) => ({ name: `${kind} ${i}` })),
  }) as unknown as EngineBuffers;
const buffers = engine("compact");
const levers = {
  shifts: SHIFT_FILES.map((_, i) => ({ name: `lever ${i}` })),
  handbrake: { name: "brake" },
} as unknown as LeverBuffers;

describe("the engine loops in the audio graph", () => {
  it("starts every loop at once inside its wrapped part, at rates that keep them in step", () => {
    const { log, sources, audio } = fakeContext();
    const loops = createEngineLoops(audio, output);
    expect(loops.kind).toBeUndefined();
    loops.play(loopMix(1800, 1, car), buffers);
    expect(loops.kind).toBe("compact");
    expect(sources).toHaveLength(6);
    sources.forEach((made, i) => {
      const loop = LOOPS[i] as (typeof LOOPS)[number];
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
    expect(sources).toHaveLength(6);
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
    expect(loops.kind).toBeUndefined();
    expect(log.filter((line) => line.includes("stop @22.8"))).toHaveLength(7);
    expect(log.some((line) => line.endsWith(" 0.000 @20"))).toBe(true);
    log.length = 0;
    sources[0]?.onended?.();
    expect(log.some((line) => line.endsWith(" off"))).toBe(true);
    loops.play(loopMix(900, 0, car), buffers);
    expect(sources).toHaveLength(12);
  });

  it("REQ-042 changes to another engine: the old one fades out at its pitch, the new one in", () => {
    const { log, sources, context, audio } = fakeContext();
    const loops = createEngineLoops(audio, output);
    const mix = loopMix(1800, 1, car);
    loops.play(mix, buffers);
    log.length = 0;
    context.currentTime = 20;
    loops.play(loopMix(1800, 1, car, "bus"), engine("bus"));
    expect(loops.kind).toBe("bus");
    expect(sources.slice(6).map((made) => made.buffer)).toEqual(engine("bus").loops);
    // The six loops and the flutter of the old engine end after 0.4 s.
    expect(log.filter((line) => line.endsWith("stop @20.4"))).toHaveLength(7);
    expect(log).toContain(`rate0 ${mix.rates[0]?.toFixed(3)} @20`);
    // Once more, and no node is new.
    loops.play(loopMix(1900, 1, car, "bus"), engine("bus"));
    expect(sources).toHaveLength(9);
  });
});

describe("the lever sounds", () => {
  it("plays one of four shifts, never the same one twice in a row", () => {
    const { sources, log, audio } = fakeContext();
    const lever = createLeverSounds(audio, output, () => 0.5);
    for (let i = 0; i < 3; i++) lever.shift(levers, 1);
    expect(sources.map((made) => made.buffer)).toEqual([2, 1, 2].map((i) => levers.shifts[i]));
    expect(log).toContain("loop0 start @10 from 0");
    expect(log).toContain("loop0 -> gain1");
    sources[0]?.onended?.();
    expect(log.at(-1)).toBe("gain1 off");
  });

  it("pitches the lever with the vehicle, and plays the handbrake", () => {
    const { sources, audio } = fakeContext();
    const lever = createLeverSounds(audio, output, () => 0);
    lever.shift(levers, 0.7);
    lever.handbrake(levers);
    lever.release(levers.handbrake);
    expect(sources.map((made) => made.playbackRate.value)).toEqual([0.7, 1, 1]);
    expect(sources[1]?.buffer).toBe(levers.handbrake);
  });
});

describe("loading the recordings", () => {
  const settled = () => new Promise((done) => setTimeout(done));
  const decoder = {
    decodeAudioData: (data: ArrayBuffer) =>
      Promise.resolve({ bytes: data.byteLength } as unknown as AudioBuffer),
  } as unknown as BaseAudioContext;
  const files = [...SHIFT_FILES, HANDBRAKE_FILE, ...LOOPS.map((loop) => loop.file)];
  const setup = (missing?: string) => {
    const asked: string[] = [];
    const recordings = createCarRecordings((file) => {
      asked.push(file);
      return file === missing
        ? Promise.reject(new Error("HTTP 404"))
        : Promise.resolve(new ArrayBuffer(asked.length));
    });
    return { asked, recordings };
  };

  it("fetches the red car and the levers once the game asks, and is ready when all are decoded", async () => {
    const { asked, recordings } = setup();
    expect(asked).toEqual([]);
    recordings.decode(decoder);
    await settled();
    expect([recordings.levers, recordings.engine("compact")]).toEqual([undefined, undefined]);
    recordings.load();
    expect(asked).toEqual(files);
    await settled();
    expect(recordings.levers).toEqual({
      shifts: [1, 2, 3, 4].map((bytes) => ({ bytes })),
      handbrake: { bytes: 5 },
    });
    expect(recordings.engine("compact")).toEqual({
      kind: "compact",
      loops: [6, 7, 8, 9, 10, 11].map((bytes) => ({ bytes })),
      release: undefined,
    });
    expect(recordings.engine("compact")).toBe(recordings.engine("compact"));
  });

  it("REQ-042 fetches another engine once, when the player first drives one", async () => {
    const { asked, recordings } = setup();
    recordings.load();
    recordings.decode(decoder);
    await settled();
    asked.length = 0;
    recordings.ask("compact");
    recordings.ask("electric");
    expect(asked).toEqual([]);
    recordings.ask("sports");
    recordings.ask("sports");
    expect(asked).toEqual([
      ...RECORDED.sports.loops.map((loop) => loop.file),
      "sounds/sports-release.wav",
    ]);
    // Until they are there, the engine of the red car plays.
    expect(recordings.engine("sports")?.kind).toBe("compact");
    await settled();
    expect(recordings.engine("sports")).toEqual({
      kind: "sports",
      loops: [1, 2, 3, 4].map((bytes) => ({ bytes })),
      release: { bytes: 5 },
    });
    expect(recordings.engine("compact")?.kind).toBe("compact");
  });

  it("REQ-042 fetches the engine of the first vehicle with the others, not before the game is ready", async () => {
    const { asked, recordings } = setup();
    recordings.ask("bus");
    expect(asked).toEqual([]);
    recordings.load();
    expect(asked).toHaveLength(files.length + 3);
    recordings.decode(decoder);
    await settled();
    expect(recordings.engine("bus")?.kind).toBe("bus");
  });

  it("stays with the generated sound when one file is missing", async () => {
    const { recordings } = setup(HANDBRAKE_FILE);
    recordings.load();
    recordings.decode(decoder);
    await settled();
    expect([recordings.levers, recordings.engine("compact")]).toEqual([undefined, undefined]);
  });

  it("REQ-042 stays with the engine of the red car when a file of another one is missing", async () => {
    const { recordings } = setup(RECORDED.diesel.loops[1]?.file);
    recordings.load();
    recordings.decode(decoder);
    recordings.ask("diesel");
    await settled();
    expect(recordings.engine("diesel")?.kind).toBe("compact");
  });
});
