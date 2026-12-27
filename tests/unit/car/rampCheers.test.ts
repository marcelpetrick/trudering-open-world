// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: a crowd cheers each jump over a ramp: which jumps count, how loud it is, and how
// the feature comes into the game and leaves it after an error.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installRampCheers } from "../../../src/car/cheers";
import type { Flight } from "../../../src/car/flight";
import type { CarState } from "../../../src/car/physics";
import {
  cheerLevel,
  createRampCheers,
  jumpLength,
  type TakeOff,
} from "../../../src/car/rampCheers";
import type { Game } from "../../../src/game/features";
import { createParts } from "../../../src/guard/parts";
import type { Ramp } from "../../../src/street/ramps";

/** They rise to the south (+z): the edges are at z = 6 and at z = 106. */
const RAMPS: readonly Ramp[] = [0, 100].map((z) => ({ x: 0, z, heading: 0, length: 6, height: 1 }));

/** A take-off at a speed (m/s) from the edge of a ramp. */
function takeOff({ z = 5.9, x = 0, speed = 25, climb = 6 } = {}): TakeOff {
  const car: CarState = { x, z, heading: 0, speed, steerAngle: 0 };
  const flight: Flight = { y: 3, climb, above: 1, top: 1, seconds: 0.02, length: 0.4 };
  return { from: car, car: { ...car, z: z + 0.4, flight } };
}
const SECOND = { z: 105.9 };

function setup({ calm = false, drives = true } = {}) {
  const state = { calm, drives };
  const cheer = vi.fn<(level: number) => void>();
  const cheers = createRampCheers({
    ...{ ramps: RAMPS, cheer },
    calm: () => state.calm,
    drives: () => state.drives,
  });
  return { state, cheer, hear: (jump: TakeOff) => cheers.takeOff(jump) };
}

describe("how far a jump goes", () => {
  it("follows from the speed, the climb and the height", () => {
    // Up for 6 / 9.81 s and 1.83 m, then down 2.83 m in 0.76 s: 1.37 s at 25 m/s.
    expect(jumpLength(takeOff().car)).toBeCloseTo(34.3, 1);
    // Backwards it goes as far.
    expect(jumpLength(takeOff({ speed: -25 }).car)).toBeCloseTo(34.3, 1);
    expect(jumpLength({ speed: 25 })).toBe(0);
  });
});

describe("how loud the crowd is", () => {
  it("grows with the length of the jump between two limits", () => {
    const levels = [3, 5, 15, 25, 45, 80].map((length) => cheerLevel(length, false));
    [0.4, 0.4, 0.55, 0.7, 1, 1].forEach((level, index) => {
      expect(levels[index]).toBeCloseTo(level, 9);
    });
  });

  it("is one low level for players who ask for calm", () => {
    expect([3, 25, 80].map((length) => cheerLevel(length, true))).toEqual([0.25, 0.25, 0.25]);
  });
});

describe("the jumps that the crowd cheers", () => {
  it("are all over a ramp, also over the same one again and shorter than before", () => {
    const { cheer, hear } = setup();
    for (const jump of [{ speed: 30 }, { speed: 15 }, SECOND, {}]) hear(takeOff(jump));
    expect(cheer).toHaveBeenCalledTimes(4);
  });

  it("are louder when they are longer, also below the longest one so far", () => {
    const { cheer, hear } = setup();
    hear(takeOff({ speed: 30 }));
    hear(takeOff({ ...SECOND, speed: 15 }));
    const [long = 0, short = 0] = cheer.mock.calls.map(([level]) => level);
    expect(long).toBeGreaterThan(short + 0.2);
    expect(short).toBeGreaterThan(0.4);
  });

  it("are only quiet for players who ask for calm, as the choice is at the jump", () => {
    const { state, cheer, hear } = setup({ calm: true });
    hear(takeOff());
    state.calm = false;
    hear(takeOff(SECOND));
    expect(cheer.mock.calls.map(([level]) => level)).toEqual([0.25, expect.closeTo(0.84, 2)]);
  });

  it("begin at the edge of a ramp, with the player at the wheel", () => {
    const { state, cheer, hear } = setup();
    // A bump of the meadow, the bounce after a landing, and a car beside a ramp.
    for (const place of [{ z: 60 }, { z: 6.5 }, { x: 3 }]) hear(takeOff(place));
    // A car that rolls over the edge falls off it: that is a hop of 1 m.
    hear(takeOff({ speed: 2, climb: 0 }));
    state.drives = false;
    hear(takeOff());
    expect(cheer).not.toHaveBeenCalled();
    state.drives = true;
    hear(takeOff());
    expect(cheer).toHaveBeenCalledOnce();
  });
});

describe("the feature in the game", () => {
  const listeners = new Map<string, (event: unknown) => void>();
  beforeEach(() => {
    listeners.clear();
    vi.stubGlobal("window", {
      addEventListener: (type: string, run: (event: unknown) => void) => listeners.set(type, run),
      removeEventListener: (type: string, run: unknown) =>
        listeners.get(type) === run && listeners.delete(type),
    });
    return () => void vi.unstubAllGlobals();
  });
  const jump = (options?: Parameters<typeof takeOff>[0]) =>
    listeners.get("take-off")?.({ detail: takeOff(options) });

  async function installed({ scenes = false } = {}) {
    const loads: { name: string; load: () => unknown }[] = [];
    const parts = createParts(vi.fn());
    const sound = { cheer: vi.fn() };
    const play = { mode: { ground: "car", flying: false } };
    const game = {
      ...{ scenes, play, ramps: RAMPS, calm: () => false },
      guard: parts,
      late: { add: (name: string, load: () => unknown) => loads.push({ name, load }) },
      get audio() {
        return sound;
      },
    };
    installRampCheers(game as unknown as Game);
    const before = listeners.size;
    for (const { load } of loads) await load();
    return { loads, before, sound, play, parts };
  }

  it("loads late, and plays the sound of the game", async () => {
    const { loads, before, sound, play } = await installed();
    expect([loads.map(({ name }) => name), before]).toEqual([["ramp cheers"], 0]);
    // In the airplane the car stands or rolls alone.
    play.mode = { ground: "car", flying: true };
    jump();
    play.mode = { ground: "walk", flying: false };
    jump();
    expect(sound.cheer).not.toHaveBeenCalled();
    play.mode = { ground: "car", flying: false };
    jump();
    expect(sound.cheer.mock.calls).toEqual([[expect.closeTo(0.84, 2)]]);
  });

  it("stays away from the scenes of the tests", async () => {
    const { loads } = await installed({ scenes: true });
    expect([loads, listeners.size]).toEqual([[], 0]);
  });

  it("goes off after an error, and the game goes on (REQ-080)", async () => {
    const { sound, parts } = await installed();
    sound.cheer.mockImplementation(() => {
      throw new Error("no sound");
    });
    expect(() => jump()).not.toThrow();
    expect(parts.caught).toMatchObject([{ part: "ramp cheers", count: 1 }]);
    expect(listeners.size).toBe(0);
  });
});
