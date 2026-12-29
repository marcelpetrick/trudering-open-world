// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-019, REQ-042: every way to a running engine starts it without a click of the levers and without
// a jump of its level or its pitch. Played on the real graph of webAudio.ts in a fake audio context.
import { describe, expect, it, vi } from "vitest";
import type { AudioCarState } from "../../../src/audio/car";
import type { CarRecordings } from "../../../src/audio/carSounds";
import { firingHz, type EngineKind, type RecordedKind } from "../../../src/audio/engine";
import { RECORDED } from "../../../src/audio/engineKinds";
import { createGameAudio, type GameAudio } from "../../../src/audio/facade";
import { createAudio } from "../../../src/audio/webAudio";
import { fakeContext } from "./fakeContext";

const DT = 1 / 60;
/** The car stands with the handbrake on, as after an arrest, or drives in the fourth gear. */
const STANDS = { rpm: 850, throttle: 0, brake: 0, gear: 1, speed: 0, slip: 0, handbrake: true };
const DRIVES = { rpm: 4000, throttle: 0.6, brake: 0, gear: 4, speed: 30, slip: 0 };
const BUGGY = {
  engine: { idleRpm: 900, redlineRpm: 5000, cylinders: 2 },
  brakeDecel: 8,
  shiftSeconds: 0.2,
};

function game() {
  const { ctx, created } = fakeContext({ follows: true });
  const audio = createGameAudio(
    () => ({ ...createAudio(ctx), wake: () => undefined, suspend: () => undefined }),
    false,
  );
  /** Sounds that end by themselves: the doors, the gear lever and the handbrake. */
  const single = () => created.filter(({ stop }) => stop.mock.calls.length > 0).length;
  /** What is heard for some seconds: the levels of the engine, its pitches, and single sounds. */
  const hear = (state: AudioCarState, seconds: number) => {
    const before = single();
    const [levels, pitches] = [new Set<number>(), new Set<number>()];
    for (let t = 0; t < seconds; t += DT) {
      audio.update(state, DT);
      const { engineLevel = NaN, engineHz = NaN } = audio.probe() ?? {};
      levels.add(engineLevel);
      pitches.add(engineHz);
    }
    return { levels: [...levels], pitches: [...pitches], clicks: single() - before };
  };
  return { audio, hear, created };
}
type Game = ReturnType<typeof game>;

/** Every recording is there at once; each buffer says which one it is. */
function recordings() {
  const buffer = (name: string) => ({ name }) as unknown as AudioBuffer;
  const asked: EngineKind[] = [];
  const car: CarRecordings = {
    load: () => undefined,
    decode: () => undefined,
    ask: (kind) => void asked.push(kind),
    engine: (kind: RecordedKind) => ({
      kind,
      loops: RECORDED[kind].loops.map(({ file }) => buffer(file)),
      release: RECORDED[kind].release === undefined ? undefined : buffer("release"),
    }),
    levers: { shifts: [buffer("lever"), buffer("lever")], handbrake: buffer("handbrake") },
  };
  return { car, asked };
}

const getsIn = ({ audio, hear }: Game) => {
  audio.unlock();
  audio.setMode("car");
  hear({ ...DRIVES, gear: 1, speed: 3, rpm: 1500 }, 2);
};

describe("an engine that the player hears starting", () => {
  it.each<[name: string, way: (game: Game) => void]>([
    [
      "the player gets in",
      ({ audio }) => {
        audio.unlock();
        audio.setMode("car");
      },
    ],
    [
      "they get in again after a flight, a new car or an arrest",
      (now) => {
        getsIn(now);
        now.hear(DRIVES, 1);
        now.audio.setMode("walk");
        now.audio.setMode("car");
      },
    ],
    [
      "another vehicle takes the place of theirs",
      (now) => {
        getsIn(now);
        now.hear(DRIVES, 1);
        now.audio.vehicle(BUGGY);
      },
    ],
  ])("turns, catches and runs, without a lever: %s", (_, way) => {
    const now = game();
    way(now);
    const { levels, clicks } = now.hear(STANDS, 2);
    expect(levels).toEqual([0, 0.3, 1]);
    expect(clicks).toBe(0);
  });
});

describe("an engine that ran before the player heard it", () => {
  const silences: [name: string, set: (audio: GameAudio, silent: boolean) => void][] = [
    ["the sound is switched on", (audio, silent) => audio.mute(silent)],
    ["the page shows again", (audio, silent) => audio.setHidden(silent)],
    ["the sound comes back after an error", (audio, silent) => audio.setOff(silent)],
  ];
  const ways: [name: string, way: (now: Game, silent: (on: boolean) => void) => void][] = [
    [
      "while they drive",
      (now, silent) => {
        getsIn(now);
        silent(true);
      },
    ],
    [
      "after they got in without it",
      ({ audio }, silent) => {
        audio.unlock();
        silent(true);
        audio.setMode("car");
      },
    ],
    [
      "after they changed the vehicle without it",
      (now, silent) => {
        getsIn(now);
        silent(true);
        now.audio.vehicle(BUGGY);
      },
    ],
  ];
  it.each(
    silences.flatMap(([when, set]) => ways.map(([how, way]) => [when, how, set, way] as const)),
  )("is there at once as it runs now: %s %s", (_, __, set, way) => {
    const now = game();
    const silent = (on: boolean) => set(now.audio, on);
    way(now, silent);
    silent(false);
    const { levels, pitches, clicks } = now.hear(DRIVES, 1);
    expect(levels).toEqual([1]);
    expect(pitches).toHaveLength(1);
    expect(clicks).toBe(0);
  });

  it("starts with its pitch, and only then the pitch glides", () => {
    const { audio, hear, created } = game();
    audio.unlock();
    audio.setMode("car");
    hear(DRIVES, 2 * DT);
    const glides = created
      .map(({ frequency }) => frequency.setTargetAtTime.mock.calls as unknown as number[][])
      .map((calls) => calls.map(([, , seconds]) => seconds))
      .filter(([first]) => first === 0);
    // The growl, the light part and the rumble.
    expect(glides).toEqual([
      [0, 0.04],
      [0, 0.04],
      [0, 0.04],
    ]);
  });

  it("does not sound twice when they got out and in again without it", () => {
    const { ctx, created } = fakeContext({ follows: true });
    const audio = createAudio(ctx, { car: recordings().car });
    audio.setMode("car");
    audio.mute(false);
    audio.update(DRIVES, DT);
    const loops = () => created.filter(({ loop, playbackRate }) => loop && playbackRate.value > 0);
    expect(loops()).toHaveLength(6);
    audio.mute(true);
    audio.setMode("walk", true);
    // The clock of the audio stands still, so what is left of the old engine is heard after it.
    expect(loops().map(({ stop }) => stop.mock.calls)).toEqual(Array(6).fill([[1 + 8 * 0.03]]));
  });

  it("is there at once when the first key comes while they drive", () => {
    const { audio, hear } = game();
    audio.setMode("car");
    audio.unlock();
    expect(hear(DRIVES, 1)).toEqual({ levels: [1], pitches: [firingHz(4000, 4)], clicks: 0 });
  });
});

describe("REQ-042 the engine of each vehicle", () => {
  const like = (kind: EngineKind) => ({
    engine: {
      ...{ idleRpm: 900, redlineRpm: 6800, cylinders: 4 },
      timbre: { kind, pitch: 1, bright: 1, rough: 0, lever: 1 },
    },
    brakeDecel: 9,
    shiftSeconds: 0.2,
  });
  async function drive() {
    const { ctx, created } = fakeContext({ follows: true });
    const { car, asked } = recordings();
    const audio = createAudio(ctx, { car });
    await vi.dynamicImportSettled();
    audio.setMode("car", true);
    audio.update(DRIVES, DT);
    /** The recordings that began to sound since the last call. */
    let seen = 0;
    const begun = () => {
      const names = created
        .slice(seen)
        .map(({ buffer }) => (buffer as { name?: string } | undefined)?.name);
      seen = created.length;
      return names.filter((name) => name !== undefined);
    };
    begun();
    /** What sounds and was not told to end yet. */
    const running = () =>
      created.filter(({ start, stop }) => start.mock.calls.length > 0 && !stop.mock.calls.length);
    return { audio, asked, begun, running };
  }
  const files = (kind: RecordedKind) => RECORDED[kind].loops.map(({ file }) => file);

  it("asks for its files and plays them in place of the engine before", async () => {
    const { audio, asked, begun, running } = await drive();
    const named = () =>
      running().filter(({ buffer }) => (buffer as { name?: string } | undefined)?.name);
    expect(audio.probe().engineKind).toBe("compact");
    expect(named()).toHaveLength(files("compact").length);
    audio.vehicle(like("bus"));
    // The old engine ends at once, so the two are never heard together.
    expect(named()).toHaveLength(0);
    expect(asked).toEqual(["bus"]);
    for (let i = 0; i < 90; i++) audio.update(DRIVES, DT);
    expect(begun()).toEqual(files("bus"));
    expect(audio.probe()).toMatchObject({ engine: "recording", engineKind: "bus" });
  });

  it("lets off the air of the turbo at a gear change up under load only", async () => {
    const { audio, begun } = await drive();
    audio.vehicle(like("sports"));
    for (let i = 0; i < 90; i++) audio.update({ ...DRIVES, throttle: 1 }, DT);
    expect(begun()).toEqual(files("sports"));
    audio.update({ ...DRIVES, throttle: 1, gear: 5 }, DT);
    expect(begun()).toEqual(["lever", "release"]);
    audio.update({ ...DRIVES, throttle: 1, gear: 4 }, DT);
    expect(begun()).toEqual(["lever"]);
    audio.update({ ...DRIVES, throttle: 0.2, gear: 5 }, DT);
    expect(begun()).toEqual(["lever"]);
    // From reverse to the first gear nothing is let off: the turbo had no pressure yet.
    audio.update({ ...DRIVES, throttle: -1, gear: -1, speed: -3 }, DT);
    begun();
    audio.update({ ...DRIVES, throttle: 1, gear: 1, speed: 0 }, DT);
    expect(begun()).toEqual(["lever"]);
  });

  it("plays the motor for an electric car, without a recording and without a lever", async () => {
    const { audio, begun, running } = await drive();
    // Each recorded engine is its loops and the one tone that makes them flutter.
    const nodesOf = (kind: RecordedKind) => files(kind).length + 1;
    const others = running().length - nodesOf("compact");
    audio.vehicle(like("electric"));
    for (let i = 0; i < 90; i++) audio.update(DRIVES, DT);
    audio.update({ ...DRIVES, gear: 5 }, DT);
    expect(begun()).toEqual([]);
    expect(audio.probe()).toMatchObject({ engine: "generated", engineKind: "electric" });
    // Its five tones.
    expect(running()).toHaveLength(others + 5);
    // A car with an engine again, and nobody in it at last.
    audio.vehicle(like("small"));
    for (let i = 0; i < 90; i++) audio.update(DRIVES, DT);
    expect([begun(), audio.probe().engineKind]).toEqual([files("small"), "small"]);
    expect(running()).toHaveLength(others + nodesOf("small"));
    audio.vehicle(like("electric"));
    audio.update(DRIVES, DT);
    audio.setMode("walk");
    expect(audio.probe().engineKind).toBeUndefined();
  });
});
