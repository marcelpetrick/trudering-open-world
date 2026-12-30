// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: two players, each with the sounds of their own vehicle: on the facade, and on the real graph
// of webAudio.ts in a fake audio context.
import { describe, expect, it, vi } from "vitest";
import type { CarRecordings } from "../../../src/audio/carSounds";
import type { EngineKind, RecordedKind } from "../../../src/audio/engine";
import { RECORDED } from "../../../src/audio/engineKinds";
import { createGameAudio, type GameAudio, type StartedAudio } from "../../../src/audio/facade";
import { createAudio } from "../../../src/audio/webAudio";
import { fakeContext } from "./fakeContext";

const DT = 1 / 60;
const [RED, BLUE] = [{ id: 0 }, { id: 1 }];
const FAST = { rpm: 4000, throttle: 1, brake: 0, gear: 4, speed: 30, slip: 0 };
const IDLES = { rpm: 900, throttle: 0, brake: 0, gear: 1, speed: 0, slip: 0 };
const EAR = { x: 0, z: 0, height: 0, rightX: 1, rightZ: 0, vx: 0, vz: 0 };
const like = (kind: EngineKind) => ({
  engine: {
    ...{ idleRpm: 900, redlineRpm: 6800, cylinders: 4 },
    timbre: { kind, pitch: 1, bright: 1, rough: 0, lever: 1 },
  },
  brakeDecel: 9,
  shiftSeconds: 0.2,
});

/** The facade on a graph that writes down who was told what. */
function facade({ unlocked = true } = {}) {
  const calls: unknown[][] = [];
  const voice = (who: string) =>
    new Proxy({} as StartedAudio, {
      get:
        (_, name) =>
        (...given: unknown[]) => {
          if (name === "of") return voice(`player ${String(given[0])}`);
          calls.push([who, name, ...given]);
          return undefined;
        },
    });
  const audio = createGameAudio(() => voice("graph"), false);
  if (unlocked) audio.unlock();
  const told = () => calls.splice(0);
  if (unlocked) told();
  return { audio, told };
}

/** What driving, walking, the seats, the menu and the pastimes of one player ask of the sound. */
type Asked = Pick<
  GameAudio,
  | "boing"
  | "crash"
  | "footstep"
  | "impact"
  | "ownHorn"
  | "picnic"
  | "propeller"
  | "ride"
  | "rolling"
  | "scrape"
  | "setMode"
  | "squeal"
  | "tracks"
  | "update"
  | "vehicle"
  | "wheelThump"
>;

describe("the facade for two players", () => {
  it("the first player is the one of the calls without a player", () => {
    const { audio, told } = facade();
    audio.of(RED).update(FAST, DT);
    audio.update(FAST, DT);
    audio.of(BLUE).update(IDLES, DT);
    expect(told()).toEqual([
      ["graph", "update", FAST, DT],
      ["graph", "update", FAST, DT],
      ["player 1", "update", IDLES, DT],
    ]);
  });

  it("each vehicle is told to its own voice", () => {
    const { audio, told } = facade();
    const blue: Asked = audio.of(BLUE);
    const slide = { slip: 1, speed: 24, soft: false };
    const scrape = { gain: 0.2, ringGain: 0.1, grindHz: 1, ringHz: 2 };
    blue.vehicle(like("bus"));
    blue.setMode("car");
    blue.tracks(5);
    blue.squeal(slide);
    blue.rolling(undefined);
    blue.scrape(scrape);
    blue.propeller(undefined);
    blue.ownHorn("bus", 0.5);
    expect(told()).toEqual([
      ["player 1", "vehicle", like("bus")],
      ["player 1", "setMode", "car"],
      ["player 1", "tracks", 5],
      ["player 1", "squeal", slide],
      ["player 1", "rolling", undefined],
      ["player 1", "scrape", scrape],
      ["player 1", "propeller", undefined],
      ["player 1", "ownHorn", "bus", 0.5],
    ]);
    expect(audio.stats).toMatchObject({ ownHorns: 1, lastHorn: "bus", lastScrapeGain: 0.2 });
  });

  it("short sounds of both go into the one graph", () => {
    const { audio, told } = facade();
    const blue = audio.of(BLUE);
    blue.footstep("grass", 0.5);
    blue.wheelThump(0.4);
    blue.impact("glass", 8);
    blue.crash("ground", 0.3);
    blue.ride("bump");
    blue.boing(2);
    blue.picnic("clink");
    expect(told()).toEqual([
      ["graph", "footstep", "grass", 0.5],
      ["graph", "wheelThump", 0.4],
      ["graph", "impact", "glass", 8],
      ["graph", "crash", "ground", 0.3],
      ["graph", "ride", "bump"],
      ["graph", "boing", 2],
      ["graph", "picnic", "clink"],
    ]);
    expect(audio.stats).toMatchObject({ footsteps: 1, wheelThumps: 1, impacts: 1, crashes: 1 });
  });

  it("each of two crashes in one step is heard, and that of the hit car goes to who drove", () => {
    const { audio, told } = facade();
    audio.impact("crash", 3);
    audio.of(BLUE).impact("crash", 15);
    // Blue's car made it: quieter than the impact of blue and louder than that of red.
    audio.crash("metal", 0.3, true, BLUE);
    audio.flush();
    audio.flush();
    expect(told()).toEqual([
      ["graph", "impact", "crash", 3],
      ["graph", "impact", "crash", 15],
    ]);
    expect(audio.stats).toMatchObject({ hits: 2, impacts: 2, crashes: 1, lastHit: "impact" });
  });

  it("the stats tell the louder one, and the mute ends the loops of both", () => {
    const { audio, told } = facade();
    audio.tracks(2);
    const quiet = audio.stats.trackLevel;
    audio.of(BLUE).tracks(20);
    expect(audio.stats.trackLevel).toBe(1);
    audio.tracks(undefined);
    expect(audio.stats.trackLevel).toBe(1);
    audio.tracks(2);
    audio.of(BLUE).tracks(undefined);
    expect(audio.stats.trackLevel).toBe(quiet);
    audio.of(BLUE).propeller(1);
    audio.of(BLUE).squeal({ slip: 1, speed: 24, soft: false });
    told();
    audio.mute(true);
    expect(told()).toEqual([
      ["graph", "mute", true],
      ["graph", "suspend"],
      ["graph", "tracks", undefined],
      ["player 1", "propeller", undefined],
      ["player 1", "squeal", undefined],
    ]);
    expect(audio.stats).toMatchObject({ trackLevel: 0, propellerLevel: 0, squealLevel: 0 });
  });

  it("each has a siren of their own, beside the chase", () => {
    const { audio, told } = facade();
    audio.siren(80);
    audio.of(BLUE).ownSiren(true);
    expect(told()).toEqual([
      ["graph", "siren", 80],
      ["graph", "siren", 0, 80],
    ]);
    audio.ownSiren(true);
    expect(told()).toEqual([["graph", "siren", 0, 0, 80]]);
    audio.ownSiren(false);
    audio.of(BLUE).ownSiren(false);
    expect(told()).toEqual([
      ["graph", "siren", 0, 80],
      ["graph", "siren", 80],
    ]);
  });

  it("the vehicles that both had before the first key begin with it", () => {
    const { audio, told } = facade({ unlocked: false });
    audio.of(BLUE).vehicle(like("diesel"));
    audio.of(BLUE).setMode("car");
    audio.unlock();
    expect(told()).toEqual([
      ["graph", "mute", false],
      ["graph", "setMode", "walk", true],
      ["player 1", "vehicle", like("diesel")],
      ["player 1", "setMode", "car", true],
    ]);
  });
});

/** The real graph. Every recording is there at once; each buffer says which one it is. */
async function graph({ later = true, recorded = true } = {}) {
  const { ctx, created } = fakeContext({ follows: true });
  const buffer = (name: string) => ({ name }) as unknown as AudioBuffer;
  const car: CarRecordings = {
    ...{ load: () => undefined, decode: () => undefined, ask: () => undefined },
    engine: (kind: RecordedKind) => ({
      ...{ kind, release: undefined },
      loops: RECORDED[kind].loops.map(({ file }) => buffer(file)),
    }),
    levers: undefined,
  };
  const audio = createGameAudio(
    () => ({
      ...createAudio(ctx, recorded ? { car } : {}),
      ...{ wake: () => undefined, suspend: () => undefined },
    }),
    false,
  );
  audio.unlock();
  if (later) await vi.dynamicImportSettled();
  /** The files that sound and were not told to end. */
  const running = () =>
    created.flatMap(({ buffer: file, start, stop }) => {
      const { name } = (file ?? {}) as { name?: string };
      return name && start.mock.calls.length > 0 && stop.mock.calls.length === 0 ? [name] : [];
    });
  /** The oscillators that sound at a pitch and were not told to end. */
  const tones = (hz: number) =>
    created.filter(
      ({ frequency, start, stop }) =>
        start.mock.calls.length > 0 &&
        stop.mock.calls.length === 0 &&
        Math.abs(frequency.value - hz) < 1e-6,
    );
  /** The last target of the engine level of each voice: the gain before its lift at 300 Hz. */
  const engines = () =>
    created
      .filter(({ frequency }) => frequency.value === 300)
      .flatMap((lift) =>
        created.filter(({ connect }) =>
          (connect.mock.calls as unknown[][]).some(([to]) => to === lift),
        ),
      )
      .map(({ gain }) => gain.setTargetAtTime.mock.calls.at(-1)?.[0])
      .filter((level) => level !== undefined);
  return { audio, created, running, tones, engines };
}
type Graph = Awaited<ReturnType<typeof graph>>;

/** Both drive for a second; the engines have started by then. */
function drive({ audio }: Graph, red: typeof FAST, blue: typeof FAST) {
  for (let i = 0; i < 90; i++) {
    audio.update(red, DT);
    audio.of(BLUE).update(blue, DT);
  }
}
const files = (kind: RecordedKind) => RECORDED[kind].loops.map(({ file }) => file);

describe("two engines in one graph", () => {
  it("each has its own kind, and one that ends leaves the other alone", async () => {
    const now = await graph();
    const { audio, running } = now;
    audio.vehicle(like("sports"));
    audio.of(BLUE).vehicle(like("bus"));
    audio.setMode("car");
    audio.of(BLUE).setMode("car");
    drive(now, FAST, FAST);
    expect(running().sort()).toEqual([...files("sports"), ...files("bus")].sort());
    audio.setMode("walk");
    expect(running()).toEqual(files("bus"));
  });

  it("two of the same model at the same speed are at most 2 dB louder than one", async () => {
    const now = await graph();
    now.audio.setMode("car");
    now.audio.of(BLUE).setMode("car");
    drive(now, FAST, FAST);
    const levels = now.engines();
    expect(levels).toHaveLength(2);
    // Both swing in step at worst, so their levels add up.
    const sum = levels.reduce((all, level) => all + level, 0);
    expect(20 * Math.log10(sum)).toBeCloseTo(2, 6);
  });

  it("an engine alone is as loud as before, also when the other player gets out", async () => {
    const now = await graph();
    now.audio.setMode("car");
    now.audio.of(BLUE).setMode("car");
    drive(now, FAST, IDLES);
    const [red] = now.engines();
    expect(red).toBeGreaterThan(0.9);
    expect(red).toBeLessThan(1);
    now.audio.of(BLUE).setMode("walk");
    // On foot the numbers of a car are not theirs.
    now.audio.of(BLUE).update(FAST, DT);
    now.audio.update(FAST, DT);
    expect(now.engines()).toEqual([1, 0]);
  });

  it("two taxis go back for each other, and one that is hardly heard leaves an engine alone", async () => {
    const now = await graph();
    const blue = now.audio.of(BLUE);
    blue.vehicle(like("electric"));
    now.audio.setMode("car");
    blue.setMode("car");
    // It stands beside an engine at full throttle: only its hum is there, which costs half a decibel.
    drive(now, FAST, { ...IDLES, rpm: 6000, throttle: 1 });
    expect(20 * Math.log10(now.engines()[0] as number)).toBeCloseTo(-0.5, 1);
    now.audio.vehicle(like("electric"));
    drive(now, { ...FAST, speed: 10 }, { ...FAST, speed: 10 });
    for (const level of now.engines()) expect(level).toBeCloseTo(10 ** (2 / 20) / 2, 6);
  });

  it("a taxi whose motor has not loaded is silent, and takes nothing from an engine", async () => {
    const now = await graph({ later: false });
    now.audio.of(BLUE).vehicle(like("electric"));
    now.audio.setMode("car");
    now.audio.of(BLUE).setMode("car");
    drive(now, FAST, FAST);
    expect(now.engines()[0]).toBe(1);
  });

  it("each taxi has a motor of its own, also when the part of it comes late", async () => {
    const now = await graph({ later: false });
    const { audio, tones } = now;
    for (const sound of [audio, audio.of(BLUE)]) {
      sound.vehicle(like("electric"));
      sound.setMode("car");
    }
    drive(now, { ...FAST, speed: 10 }, { ...FAST, speed: 20 });
    // The lowest tone of the whine is 90 Hz for each m/s.
    expect([tones(900), tones(1800)].map(({ length }) => length)).toEqual([0, 0]);
    await vi.dynamicImportSettled();
    drive(now, { ...FAST, speed: 10 }, { ...FAST, speed: 13 });
    expect([tones(900), tones(1170)].map(({ length }) => length)).toEqual([1, 1]);
    audio.of(BLUE).setMode("walk");
    expect([tones(900), tones(1170)].map(({ length }) => length)).toEqual([1, 0]);
  });
});

describe("two horns in one graph", () => {
  it("sound at once, and each ends with its own key", async () => {
    const { audio, created } = await graph();
    audio.of(BLUE).setMode("walk");
    const before = created.length;
    const discs = () =>
      created
        .slice(before)
        .filter(({ setPeriodicWave }) => setPeriodicWave.mock.calls.length > 0)
        .map(({ frequency, stop }) => [
          (frequency.linearRampToValueAtTime.mock.calls as number[][])[0]?.[0],
          stop.mock.calls.length,
        ]);
    audio.ownHorn("hatchback");
    audio.of(BLUE).ownHorn("tank");
    // Each knows its longest time; only a horn that is cut off or let go gets another end.
    expect(discs()).toEqual([
      [415, 1],
      [520, 1],
      [104, 1],
      [131, 1],
    ]);
    audio.of(BLUE).ownHorn(undefined);
    expect(discs().map(([, ends]) => ends)).toEqual([1, 1, 2, 2]);
    audio.mute(true);
    expect(discs().map(([, ends]) => ends)).toEqual([2, 2, 3, 3]);
  });

  it("two horns pressed before their part has loaded both sound with it", async () => {
    const { audio, created } = await graph({ later: false });
    audio.ownHorn("hatchback");
    audio.of(BLUE).ownHorn("tank");
    const before = created.length;
    await vi.dynamicImportSettled();
    expect(created.slice(before).filter(({ start }) => start.mock.calls.length > 0)).toHaveLength(
      4,
    );
  });
});

describe("the traffic between two players", () => {
  it("a horn is as loud as for the nearer one, and follows whom it comes near", async () => {
    const { audio, created } = await graph();
    const ears = [EAR, { ...EAR, x: 200 }];
    const honk = { id: 3, variant: 1, pattern: "tap", seconds: 0.4, z: 0 } as const;
    const before = created.length;
    audio.honk(1, { ...honk, x: 190 }, ears);
    const [side, level] = created.slice(before);
    // Ten metres from the second one, on their left.
    expect(level?.gain.value).toBeCloseTo(0.16 * 0.5, 9);
    expect(side?.pan.value).toBeCloseTo(-0.85, 9);
    audio.horns(ears, () => ({ x: 20, z: 0, vx: 0, vz: 0 }));
    expect(level?.gain.value).toBeCloseTo(0.16 * 0.25, 9);
    expect(side?.pan.value).toBeCloseTo(0.85, 9);
  });
});

describe("the made engine for two", () => {
  it("both sound without the recordings, each at its own pitch", async () => {
    const now = await graph({ recorded: false });
    now.audio.setMode("car");
    now.audio.of(BLUE).setMode("car");
    drive(now, FAST, { ...FAST, rpm: 3000 });
    // Four cylinders fire twice in each turn; two voices play that pitch.
    expect(now.tones((4000 / 60) * 2)).toHaveLength(2);
    expect(now.tones((3000 / 60) * 2)).toHaveLength(2);
    expect(now.audio.probe()).toMatchObject({ engine: "generated", engineHz: (4000 / 60) * 2 });
  });
});
