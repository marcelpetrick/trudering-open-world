// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import * as carSound from "../../../src/audio/car";
import {
  DEFAULT_BRAKE_DECEL,
  DEFAULT_SHIFT_SECONDS,
  QUIET,
  SQUEAL_SPEED,
  START_DELAY,
  TOP_SPEED,
  brakeSound,
  crackleRate,
  reverseWhine,
  scatter,
  shiftEvent,
  skidGain,
  startEngine,
  stepCarSound,
  stopEngine,
  wind,
  type AudioCarState,
  type CarSoundMemory,
} from "../../../src/audio/car";
import {
  DEFAULT_ENGINE,
  engineVoice,
  type EngineKind,
  type EngineSpec,
} from "../../../src/audio/engine";

const still: AudioCarState = { rpm: 850, throttle: 0, brake: 0, gear: 1, speed: 0, slip: 0 };
/** A random source that always returns the same value. */
const fixed = (value: number) => () => value;
/** A running engine, long after the start flare. */
const running: CarSoundMemory = {
  ...startEngine(QUIET),
  engineTime: 10,
  gear: 1,
  fresh: false,
};

/** Every number in a value, nested, as a list; used to check that no output is NaN or infinite. */
function numbers(value: unknown): number[] {
  if (typeof value === "number") return [value];
  if (Array.isArray(value)) return value.flatMap(numbers);
  if (value && typeof value === "object") return Object.values(value).flatMap(numbers);
  return [];
}
const allFinite = (value: unknown) => numbers(value).every(Number.isFinite);

describe("shiftEvent", () => {
  it("names each kind of gear change", () => {
    expect(shiftEvent(2, 2)).toBeUndefined();
    expect(shiftEvent(2, 3)).toBe("up");
    expect(shiftEvent(0, 1)).toBe("up");
    expect(shiftEvent(-1, 1)).toBe("up");
    expect(shiftEvent(4, 3)).toBe("down");
    expect(shiftEvent(1, -1)).toBe("reverse");
    expect(shiftEvent(3, 0)).toBe("neutral");
  });
});

describe("brakeSound", () => {
  it("scales with the car's strongest braking, 9 m/s² by default", () => {
    expect(DEFAULT_BRAKE_DECEL).toBe(9);
    expect(brakeSound(9, 20)).toEqual(brakeSound(9, 20, 9));
  });
  it("is silent below 45 % of the strongest braking and squeals fully from 90 %", () => {
    expect(brakeSound(4.5, 20, 10)).toEqual({ squealGain: 0, squealHz: 2600, absDepth: 0 });
    const half = brakeSound(6.75, 20, 10);
    expect(half.squealGain).toBeCloseTo(0.06, 10);
    expect(half.squealHz).toBeCloseTo(3050, 6);
    expect(half.absDepth).toBe(0);
    expect(brakeSound(9, 20, 10)).toEqual({ squealGain: 0.12, squealHz: 3500, absDepth: 1 });
  });
  it("squeals only above 30 km/h (REQ-019) and fades in over the next 3 m/s", () => {
    expect(SQUEAL_SPEED).toBeCloseTo(30 / 3.6, 12);
    expect(brakeSound(9, 0, 10).squealGain).toBe(0);
    expect(brakeSound(9, SQUEAL_SPEED, 10).squealGain).toBe(0);
    expect(brakeSound(9, SQUEAL_SPEED + 1.5, 10).squealGain).toBeCloseTo(0.06, 10);
    expect(brakeSound(9, SQUEAL_SPEED + 3, 10).squealGain).toBeCloseTo(0.12, 10);
  });
  it("pulses like ABS from 80 % of the strongest braking above 3 m/s only", () => {
    expect(brakeSound(7.9, 20, 10).absDepth).toBe(0);
    expect(brakeSound(8, 20, 10).absDepth).toBe(1);
    expect(brakeSound(9, 3, 10).absDepth).toBe(0);
    expect(brakeSound(9, 3.1, 10).absDepth).toBe(1);
  });
});

describe("skidGain", () => {
  it("starts at slip 0.15 and is full at 0.5", () => {
    expect(skidGain(0.15, 10)).toBe(0);
    expect(skidGain(0.325, 10)).toBeCloseTo(0.15, 10);
    expect(skidGain(0.5, 10)).toBeCloseTo(0.3, 10);
    expect(skidGain(2, 10)).toBeCloseTo(0.3, 10);
  });
  it("fades out below 2 m/s", () => {
    expect(skidGain(0.5, 1)).toBeCloseTo(0.15, 10);
    expect(skidGain(0.5, 0)).toBe(0);
  });
});

describe("wind", () => {
  it("rises with the square of speed up to 200 km/h", () => {
    expect(TOP_SPEED).toBeCloseTo(55.556, 3);
    expect(wind(0)).toEqual({ gain: 0, cutoffHz: 300 });
    const half = wind(TOP_SPEED / 2);
    expect(half.gain).toBeCloseTo(0.0625, 10);
    expect(half.cutoffHz).toBeCloseTo(1650, 6);
    expect(wind(TOP_SPEED).gain).toBeCloseTo(0.25, 10);
    expect(wind(2 * TOP_SPEED)).toEqual(wind(TOP_SPEED));
  });
});

describe("reverseWhine", () => {
  it("whines at 17 orders of the engine in reverse when moving", () => {
    expect(reverseWhine(-1, 1200, 2)).toEqual({ hz: 340, gain: 0.06 });
    expect(reverseWhine(-1, 1200, 1).gain).toBeCloseTo(0.03, 10);
  });
  it("is silent in a forward gear", () => {
    expect(reverseWhine(1, 1200, 5).gain).toBe(0);
  });
});

describe("crackleRate", () => {
  it("pops on the overrun above 2500 rpm, most just after lifting off", () => {
    expect(crackleRate(5500, 0, 0)).toBe(18);
    expect(crackleRate(4000, 0, 0)).toBeCloseTo(9, 10);
    expect(crackleRate(5500, 0, 1.25)).toBeCloseTo(9, 10);
    expect(crackleRate(5500, 0, 2.5)).toBe(0);
    expect(crackleRate(5500, 0, 4)).toBe(0);
  });
  it("is quiet on the throttle or at low rpm", () => {
    expect(crackleRate(5500, 0.05, 0)).toBe(0);
    expect(crackleRate(2500, 0, 0)).toBe(0);
  });
});

describe("scatter", () => {
  it("places floor(rate * dt + u) events at random offsets within dt", () => {
    expect(scatter(18, 0.1, fixed(0.5))).toEqual([0.05, 0.05]);
    expect(scatter(18, 0.1, fixed(0.1))).toEqual([0.010000000000000002]);
    expect(scatter(0, 0.1, fixed(0.99))).toEqual([]);
  });
});

describe("startEngine and stopEngine", () => {
  it("has the engine run at once after a start that nobody could hear", () => {
    const { engineLevel, starter } = stepCarSound(
      startEngine(QUIET, true),
      still,
      1 / 60,
      DEFAULT_ENGINE,
      fixed(0.5),
    );
    expect([engineLevel, starter]).toEqual([1, 0]);
  });

  it("starts after the door delay and stops at once", () => {
    expect(START_DELAY).toBe(0.35);
    const started = startEngine(QUIET);
    expect(started.running).toBe(true);
    expect(started.engineTime).toBe(-0.35);
    expect(stopEngine(started).running).toBe(false);
  });
});

describe("stepCarSound", () => {
  it("is silent with the engine off", () => {
    const frame = stepCarSound(QUIET, still, 1 / 60, DEFAULT_ENGINE, fixed(0.5));
    expect(frame.rpm).toBe(0);
    expect(frame.engineLevel).toBe(0);
    expect(frame.starter).toBe(0);
    expect(frame.crackles).toEqual([]);
  });
  it("cranks, flares and idles after a start", () => {
    let memory = startEngine(QUIET);
    const levels: number[] = [];
    const rpms: number[] = [];
    for (let i = 0; i < 180; i++) {
      const frame = stepCarSound(memory, { ...still, rpm: 0 }, 1 / 60, DEFAULT_ENGINE, fixed(0.5));
      memory = frame.memory;
      levels.push(frame.starter);
      rpms.push(frame.rpm);
    }
    expect(levels[10]).toBe(0); // door delay
    expect(levels[30]).toBe(1); // cranking
    expect(levels[70]).toBe(0); // caught
    expect(Math.max(...rpms)).toBeGreaterThan(1600);
    expect(rpms[179]).toBeGreaterThan(850);
    expect(rpms[179]).toBeLessThan(900);
  });
  it("cranks at 300 rpm even when the car already reports idle", () => {
    const memory = { ...startEngine(QUIET), engineTime: 0.1, gear: 1 };
    expect(stepCarSound(memory, still, 0.1, DEFAULT_ENGINE, fixed(0)).rpm).toBe(300);
  });
  it("follows the car rpm and throttle when running", () => {
    const state = { ...still, rpm: 3000, throttle: 0.8, speed: 10 };
    const frame = stepCarSound(running, state, 1 / 60, DEFAULT_ENGINE, fixed(0.5));
    expect(frame.rpm).toBe(3000);
    expect(frame.load).toBe(0.8);
    expect(frame.engineLevel).toBe(1);
    expect(frame.voice).toEqual(engineVoice(3000, 0.8, DEFAULT_ENGINE));
    expect(frame.event).toBeUndefined();
    expect(frame.memory.speed).toBe(10);
  });
  it("takes the reverse pedal (negative throttle) as load", () => {
    const state = { ...still, rpm: 1500, throttle: -0.6, gear: -1, speed: -2 };
    const frame = stepCarSound({ ...running, gear: -1 }, state, 1 / 60, DEFAULT_ENGINE, fixed(0));
    expect(frame.load).toBe(0.6);
  });
  it("never goes over the redline", () => {
    const frame = stepCarSound(
      running,
      { ...still, rpm: 9000, throttle: 1 },
      0.01,
      DEFAULT_ENGINE,
      fixed(0),
    );
    expect(frame.rpm).toBe(6500);
  });
  it("closes the throttle for the length of a shift and lets the engine fall to the new gear", () => {
    expect(DEFAULT_SHIFT_SECONDS).toBe(0.25);
    const memory = { ...running, overrun: 0, rpm: 6000 };
    const state = { ...still, rpm: 4000, throttle: 1, gear: 2, speed: 15 };
    const step = (from: CarSoundMemory) =>
      stepCarSound(from, state, 0.1, DEFAULT_ENGINE, fixed(0.99), DEFAULT_BRAKE_DECEL, 0.4);
    const start = step(memory);
    expect(start.event).toBe("up");
    expect([start.load, start.rpm]).toEqual([0, 6000]);
    // The closed throttle of a shift is not an overrun: the exhaust does not pop over the lever.
    expect(crackleRate(6000, 0, 0.1)).toBeGreaterThan(0);
    expect(start.crackles).toEqual([]);
    const quarter = step(start.memory);
    const half = step(quarter.memory);
    // A smooth fall: slow at both ends, half of the way at half of the time.
    expect(quarter.rpm).toBeCloseTo(4000 + 2000 * 0.84375, 6);
    expect(half.rpm).toBeCloseTo(5000, 6);
    expect(half.load).toBe(0);
    const after = step(step(half.memory).memory);
    expect([after.load, after.rpm]).toEqual([1, 4000]);
    expect(after.memory.shiftLeft).toBe(0);
  });
  it("revs the engine up to the new gear on a downshift", () => {
    const memory = { ...running, gear: 3, rpm: 2000 };
    const state = { ...still, rpm: 3000, throttle: 0.9, gear: 2, speed: 15 };
    const start = stepCarSound(memory, state, 0.125, DEFAULT_ENGINE, fixed(0));
    expect(start.event).toBe("down");
    expect([start.load, start.rpm]).toEqual([0, 2000]);
    const middle = stepCarSound(start.memory, state, 0.125, DEFAULT_ENGINE, fixed(0));
    expect(middle.rpm).toBeCloseTo(2500, 6);
    const end = stepCarSound(middle.memory, state, 0.125, DEFAULT_ENGINE, fixed(0));
    expect([end.load, end.rpm]).toEqual([0.9, 3000]);
  });
  it("shifts into reverse with the lever alone, without a glide", () => {
    const memory = { ...running, rpm: 850 };
    const state = { ...still, gear: -1, throttle: -1 };
    const frame = stepCarSound(memory, state, 1 / 60, DEFAULT_ENGINE, fixed(0));
    expect([frame.event, frame.load, frame.memory.shiftLeft]).toEqual(["reverse", 1, 0]);
  });
  it("names the pull of the handbrake once, not the hold and not the release", () => {
    let memory = running;
    const pulls = [false, true, true, false, undefined, true].map((handbrake) => {
      const frame = stepCarSound(
        memory,
        handbrake === undefined ? still : { ...still, handbrake },
        1 / 60,
        DEFAULT_ENGINE,
        fixed(0),
      );
      memory = frame.memory;
      return frame.handbrake;
    });
    expect(pulls).toEqual([false, true, false, false, false, true]);
  });
  it("does not click for a handbrake that is on as the player gets in", () => {
    const entered = startEngine(QUIET);
    const frame = stepCarSound(
      entered,
      { ...still, handbrake: true },
      1 / 60,
      DEFAULT_ENGINE,
      fixed(0),
    );
    expect(frame.handbrake).toBe(false);
  });
  it("squeals and pulses when braking hard", () => {
    const memory = { ...running, speed: 20 };
    const state = { ...still, rpm: 2000, brake: 1, speed: 20 - 9 / 60 };
    const frame = stepCarSound(memory, state, 1 / 60, DEFAULT_ENGINE, fixed(0));
    expect(frame.brake).toEqual(brakeSound(9, 20 - 9 / 60));
    expect(frame.brake.absDepth).toBe(1);
  });
  it("uses the given strongest braking", () => {
    const memory = { ...running, speed: 20 };
    const state = { ...still, rpm: 2000, brake: 1, speed: 20 - 7.5 / 60 };
    const soft = stepCarSound(memory, state, 1 / 60, DEFAULT_ENGINE, fixed(0), 20);
    expect(soft.brake.absDepth).toBe(0);
    expect(stepCarSound(memory, state, 1 / 60, DEFAULT_ENGINE, fixed(0), 7.5).brake.absDepth).toBe(
      1,
    );
  });
  it("does not squeal when slowing down without the brake", () => {
    const memory = { ...running, speed: 20 };
    const state = { ...still, rpm: 2000, speed: 19 };
    expect(stepCarSound(memory, state, 1 / 60, DEFAULT_ENGINE, fixed(0)).brake.squealGain).toBe(0);
  });
  it("measures the deceleration on the speed magnitude, also in reverse", () => {
    const memory = { ...running, speed: -15, gear: -1 };
    const state = { ...still, rpm: 2000, brake: 1, gear: -1, speed: -15 + 9 / 60 };
    expect(
      stepCarSound(memory, state, 1 / 60, DEFAULT_ENGINE, fixed(0)).brake.squealGain,
    ).toBeCloseTo(0.12, 6);
  });
  it("ignores a frame without time", () => {
    const memory = { ...running, speed: 20 };
    const frame = stepCarSound(
      memory,
      { ...still, brake: 1, speed: 10 },
      0,
      DEFAULT_ENGINE,
      fixed(0.99),
    );
    expect(frame.brake.squealGain).toBe(0);
    expect(frame.crackles).toEqual([]);
  });
  it("adds skid, wind and reverse whine from the state", () => {
    const state = { ...still, rpm: 1200, gear: -1, speed: -3, slip: 0.5 };
    const frame = stepCarSound({ ...running, gear: -1 }, state, 1 / 60, DEFAULT_ENGINE, fixed(0));
    expect(frame.skid).toBeCloseTo(0.3, 10);
    expect(frame.wind).toEqual(wind(3));
    expect(frame.whine).toEqual(reverseWhine(-1, 1200, 3));
  });
  it("crackles after lifting off at high rpm and counts the overrun time", () => {
    const state = { ...still, rpm: 5500, throttle: 0, gear: 4, speed: 30 };
    const memory = { ...running, gear: 4, overrun: 0 };
    const frame = stepCarSound(memory, state, 0.1, DEFAULT_ENGINE, fixed(0.5));
    expect(frame.memory.overrun).toBeCloseTo(0.1, 10);
    expect(frame.crackles).toEqual(scatter(crackleRate(5500, 0, 0.1), 0.1, fixed(0.5)));
    expect(frame.crackles.length).toBe(2);
    const onThrottle = stepCarSound(
      memory,
      { ...state, throttle: 1 },
      0.1,
      DEFAULT_ENGINE,
      fixed(0.5),
    );
    expect(onThrottle.memory.overrun).toBe(0);
    expect(onThrottle.crackles).toEqual([]);
  });
});

describe("stepCarSound with bad numbers", () => {
  const bad = [Number.NaN, Infinity, -Infinity, undefined as unknown as number];
  const fields = ["rpm", "throttle", "brake", "gear", "speed", "slip"] as const;
  it("gives finite output and memory for any non-finite field of the state", () => {
    for (const field of fields) {
      for (const value of bad) {
        const frame = stepCarSound(
          running,
          { ...still, rpm: 3000, brake: 1, speed: 10, [field]: value },
          1 / 60,
          DEFAULT_ENGINE,
          fixed(0.5),
        );
        expect(allFinite(frame), `${field}=${value}`).toBe(true);
      }
    }
  });
  it("treats a non-finite field as 0, and a bad gear as the last gear", () => {
    const state = { ...still, rpm: 3000, speed: 10 };
    const frame = (patch: Partial<AudioCarState>) =>
      stepCarSound(running, { ...state, ...patch }, 1 / 60, DEFAULT_ENGINE, fixed(0.5));
    expect(frame({ slip: Number.NaN })).toEqual(frame({ slip: 0 }));
    expect(frame({ speed: Infinity })).toEqual(frame({ speed: 0 }));
    expect(frame({ rpm: Number.NaN })).toEqual(frame({ rpm: 0 }));
    expect(frame({ gear: Number.NaN })).toEqual(frame({ gear: running.gear }));
    expect(frame({ gear: Number.NaN }).event).toBeUndefined();
  });
  it("keeps the memory clean after a frame with a bad dt", () => {
    for (const dt of [Number.NaN, Infinity, -1]) {
      let memory = stepCarSound(running, still, dt, DEFAULT_ENGINE, fixed(0.5)).memory;
      expect(memory.engineTime).toBe(10);
      for (let i = 0; i < 100; i++) {
        memory = stepCarSound(memory, still, 1 / 60, DEFAULT_ENGINE, fixed(0.5)).memory;
      }
      const frame = stepCarSound(memory, still, 1 / 60, DEFAULT_ENGINE, fixed(0.5));
      expect(allFinite(frame), `dt=${dt}`).toBe(true);
      expect(frame.rpm).toBe(850);
    }
  });
  it("treats a bad dt like a frame without time", () => {
    const memory = { ...running, speed: 20 };
    const state = { ...still, brake: 1, speed: 10 };
    const frame = stepCarSound(memory, state, Number.NaN, DEFAULT_ENGINE, fixed(0.99));
    expect(frame).toEqual(stepCarSound(memory, state, 0, DEFAULT_ENGINE, fixed(0.99)));
  });
});

describe("the first frame after a silence", () => {
  const then = { ...running, gear: 2, speed: 40, rpm: 6000, shiftLeft: 0.1, overrun: 0 };
  const now = { ...still, rpm: 4000, gear: 4, speed: 20, brake: 1, handbrake: true };
  const hear = (memory: CarSoundMemory) =>
    stepCarSound(memory, now, 1 / 60, DEFAULT_ENGINE, fixed(0.99));

  it("takes over the gear, the levers, the speed and the engine speed as they are now", () => {
    const first = hear({ ...then, fresh: true });
    expect([first.event, first.handbrake, first.rpm]).toEqual([undefined, false, 4000]);
    expect(first.brake).toEqual({ squealGain: 0, squealHz: 2600, absDepth: 0 });
    expect(first.crackles).toEqual([]);
    expect(first.fresh).toBe(true);
    expect(first.memory).toMatchObject({ gear: 4, speed: 20, handbrake: true, fresh: false });
  });

  it("is the only one that does", () => {
    const next = hear(then);
    expect([next.event, next.handbrake, next.fresh]).toEqual(["up", true, false]);
    expect(next.brake.absDepth).toBe(1);
    expect(startEngine(then).fresh).toBe(true);
  });
});

describe("the first frame after entering the car", () => {
  it("takes over the gear without a shift sound", () => {
    const entered = startEngine({ ...QUIET, gear: 0 });
    const frame = stepCarSound(entered, still, 1 / 60, DEFAULT_ENGINE, fixed(0.5));
    expect(frame.event).toBeUndefined();
    expect(frame.memory.gear).toBe(1);
    expect(frame.load).toBe(0);
  });
  it("still names a shift once the engine has caught", () => {
    const frame = stepCarSound(
      { ...running, gear: 1 },
      { ...still, gear: 2 },
      1 / 60,
      DEFAULT_ENGINE,
      fixed(0.5),
    );
    expect(frame.event).toBe("up");
  });
});

it("uses the measured brake slip and distinguishes ground at the same speed", () => {
  const memory = { ...running, speed: 20 };
  const base = { ...still, speed: 20, brake: 1 };
  const asphalt = stepCarSound(
    memory,
    { ...base, surface: "carriageway", brakeSlip: 0 },
    1 / 60,
    DEFAULT_ENGINE,
    fixed(0),
  );
  const paving = stepCarSound(
    memory,
    { ...base, surface: "sidewalk", brakeSlip: 0.675 },
    1 / 60,
    DEFAULT_ENGINE,
    fixed(0),
  );
  const grass = stepCarSound(
    memory,
    { ...base, surface: "other", brakeSlip: 0.9, slip: 0.5 },
    1 / 60,
    DEFAULT_ENGINE,
    fixed(0),
  );
  expect(asphalt.brake.squealGain).toBe(0);
  expect(paving.brake.squealGain).toBeCloseTo(0.06, 10);
  expect(grass.brake.squealGain).toBeCloseTo(0.12, 10);
  expect(asphalt.tyres).toEqual({ gain: 0.022, cutoffHz: 850, toneHz: 1050 });
  expect(paving.tyres).toEqual({ gain: 0.034, cutoffHz: 540, toneHz: 780 });
  expect(grass.tyres).toEqual({ gain: 0.046, cutoffHz: 320, toneHz: 550 });
  expect(grass.skid).toBeCloseTo(0.3, 10);
});

it("the tyres make no rolling noise in the air, and the engine and the wind go on (REQ-067)", () => {
  const drive = { ...still, speed: 25, surface: "carriageway" } as const;
  const sound = (state: AudioCarState) =>
    stepCarSound({ ...running, speed: 25 }, state, 1 / 60, DEFAULT_ENGINE, fixed(0));
  const [ground, air] = [sound(drive), sound({ ...drive, airborne: true })];
  expect(ground.tyres.gain).toBeGreaterThan(0.02);
  expect(air.tyres).toEqual({ ...ground.tyres, gain: 0 });
  expect({ ...air, tyres: ground.tyres }).toEqual(ground);
});

it("scales crash, glass and debris separately from a light tap to a hard impact", () => {
  expect(carSound).toHaveProperty("impactVoice");
  expect(carSound.impactVoice("crash", 0)).toEqual({ gain: 0, hz: 180, decay: 0.1 });
  expect(carSound.impactVoice("crash", 15)).toEqual({ gain: 0.325, hz: 270, decay: 0.2 });
  expect(carSound.impactVoice("glass", 30)).toEqual({ gain: 0.22, hz: 6400, decay: 0.24 });
  expect(carSound.impactVoice("debris", 60)).toEqual({ gain: 0.38, hz: 1850, decay: 0.28 });
  expect(carSound.impactVoice("glass", Number.NaN).gain).toBe(0);
});

describe("the kinds of engine (REQ-042)", () => {
  const as = (kind: EngineKind): EngineSpec => ({
    ...DEFAULT_ENGINE,
    timbre: { kind, pitch: 1, bright: 1, rough: 0, lever: 1 },
  });
  const pops = (kind: EngineKind) =>
    stepCarSound(
      { ...running, gear: 3, overrun: 0 },
      { ...still, rpm: 5500, gear: 3, speed: 25 },
      0.1,
      as(kind),
      fixed(0.5),
    ).crackles.length;

  it("only petrol engines pop when the driver lifts the foot", () => {
    expect([pops("compact"), pops("small"), pops("sports")]).toEqual([2, 2, 2]);
    expect([pops("diesel"), pops("bus"), pops("electric")]).toEqual([0, 0, 0]);
  });

  it("an electric motor has no gears: no lever, no pause and no whine of a reverse gear", () => {
    const state = { ...still, rpm: 3000, throttle: 1, gear: 3, speed: 15 };
    const shift = (kind: EngineKind, now = state) =>
      stepCarSound({ ...running, gear: 2, rpm: 5000 }, now, 1 / 60, as(kind), fixed(0));
    expect(shift("small")).toMatchObject({ event: "up", load: 0, rpm: 5000 });
    expect(shift("electric")).toMatchObject({ event: undefined, load: 1, rpm: 3000 });
    const back = { ...state, gear: -1, speed: -5 };
    expect(shift("small", back).whine.gain).toBeCloseTo(0.06, 10);
    expect(shift("electric", back).whine.gain).toBe(0);
  });

  it("an electric motor needs no starter", () => {
    const starts = (kind: EngineKind) =>
      stepCarSound({ ...running, engineTime: 0.1 }, still, 1 / 60, as(kind), fixed(0));
    expect(starts("small")).toMatchObject({ starter: 1, engineLevel: 0.3 });
    expect(starts("electric")).toMatchObject({ starter: 0, engineLevel: 1 });
  });
});
