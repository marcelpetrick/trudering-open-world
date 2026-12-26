// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-019, REQ-042: every way to a running engine starts it without a click of the levers and without
// a jump of its level or its pitch. Played on the real graph of webAudio.ts in a fake audio context.
import { describe, expect, it } from "vitest";
import type { AudioCarState } from "../../../src/audio/car";
import { ENGINE_LOOPS, type CarRecordings } from "../../../src/audio/carSounds";
import { firingHz } from "../../../src/audio/engine";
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
    const none = {} as AudioBuffer;
    const buffers = { loops: ENGINE_LOOPS.map(() => none), shifts: [none], handbrake: none };
    const car: CarRecordings = { load: () => undefined, decode: () => undefined, buffers };
    const audio = createAudio(ctx, { car });
    audio.setMode("car");
    audio.mute(false);
    audio.update(DRIVES, DT);
    const loops = () => created.filter(({ loop, playbackRate }) => loop && playbackRate.value > 0);
    expect(loops()).toHaveLength(5);
    audio.mute(true);
    audio.setMode("walk", true);
    // The clock of the audio stands still, so what is left of the old engine is heard after it.
    expect(loops().map(({ stop }) => stop.mock.calls)).toEqual(Array(5).fill([[1 + 8 * 0.03]]));
  });

  it("is there at once when the first key comes while they drive", () => {
    const { audio, hear } = game();
    audio.setMode("car");
    audio.unlock();
    expect(hear(DRIVES, 1)).toEqual({ levels: [1], pitches: [firingHz(4000, 4)], clicks: 0 });
  });
});
