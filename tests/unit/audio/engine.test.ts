// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  CRANK_SECONDS,
  DEFAULT_ENGINE,
  engineLevel,
  engineVoice,
  firingHz,
  ignitionRpm,
  rpmFraction,
  starterLevel,
} from "../../../src/audio/engine";

describe("firingHz", () => {
  it("fires cylinders / 2 times per crank turn (four-stroke)", () => {
    expect(firingHz(6000, 4)).toBe(200);
    expect(firingHz(850, 4)).toBeCloseTo(28.333, 3);
    expect(firingHz(3000, 6)).toBe(150);
  });
  it("is zero for a stopped or negative rpm", () => {
    expect(firingHz(0, 4)).toBe(0);
    expect(firingHz(-100, 4)).toBe(0);
  });
});

describe("DEFAULT_ENGINE", () => {
  it("is a four-cylinder engine idling at 850 rpm with a 6500 rpm redline", () => {
    expect(DEFAULT_ENGINE).toEqual({ idleRpm: 850, redlineRpm: 6500, cylinders: 4 });
  });
  it("covers 200 km/h in 6th gear below the redline with a typical gearing", () => {
    // 6th gear 0.69, final drive 3.9, wheel radius 0.31 m.
    const rpm = ((200 / 3.6 / 0.31) * 0.69 * 3.9 * 60) / (2 * Math.PI);
    expect(rpm).toBeCloseTo(4605.2, 1);
    expect(rpm).toBeLessThan(DEFAULT_ENGINE.redlineRpm);
    expect(engineVoice(rpm, 1, DEFAULT_ENGINE).limiterDepth).toBe(0);
    expect(engineVoice(rpm, 1, DEFAULT_ENGINE).fundamentalHz).toBeCloseTo(153.5, 1);
  });
});

describe("rpmFraction", () => {
  it("is 0 at idle, 1 at the redline and clamped outside", () => {
    expect(rpmFraction(850, DEFAULT_ENGINE)).toBe(0);
    expect(rpmFraction(6500, DEFAULT_ENGINE)).toBe(1);
    expect(rpmFraction(3675, DEFAULT_ENGINE)).toBe(0.5);
    expect(rpmFraction(100, DEFAULT_ENGINE)).toBe(0);
    expect(rpmFraction(9000, DEFAULT_ENGINE)).toBe(1);
  });
});

describe("engineVoice", () => {
  it("idles with the light voice, a strong rumble and the idle wobble", () => {
    const voice = engineVoice(850, 0, DEFAULT_ENGINE);
    expect(voice.fundamentalHz).toBeCloseTo(28.333, 3);
    expect(voice.rumbleHz).toBeCloseTo(14.167, 3);
    expect(voice.growlGain).toBe(0);
    expect(voice.lightGain).toBeCloseTo(0.1, 10);
    expect(voice.rumbleGain).toBeCloseTo(0.15, 10);
    expect(voice.intakeHz).toBeCloseTo(485, 6);
    expect(voice.intakeGain).toBeCloseTo(0.025, 10);
    expect(voice.exhaustCutoffHz).toBeCloseTo(263.333, 3);
    expect(voice.exhaustGain).toBeCloseTo(0.11, 10);
    expect(voice.drive).toBe(1);
    expect(voice.wobbleCents).toBe(12);
    expect(voice.limiterDepth).toBe(0);
  });
  it("growls at full throttle and high rpm, with no wobble", () => {
    const voice = engineVoice(6000, 1, DEFAULT_ENGINE);
    const r = (6000 - 850) / (6500 - 850);
    expect(voice.fundamentalHz).toBe(200);
    expect(voice.growlGain).toBeCloseTo(0.3 * (0.5 + 0.5 * r), 10);
    expect(voice.lightGain).toBe(0);
    expect(voice.rumbleGain).toBeCloseTo(0.25 * (1 - 0.6 * r), 10);
    expect(voice.intakeHz).toBe(1000);
    expect(voice.intakeGain).toBeCloseTo(0.025 + 0.18 * (0.25 + 0.75 * r), 10);
    expect(voice.exhaustCutoffHz).toBe(1550);
    expect(voice.exhaustGain).toBeCloseTo(0.155 + 0.075 * (1 - r) ** 4, 10);
    expect(voice.drive).toBe(4);
    expect(voice.wobbleCents).toBeCloseTo(12 * (1 - r) ** 4, 10);
  });
  it("clamps the load to 0..1", () => {
    expect(engineVoice(3000, 2, DEFAULT_ENGINE)).toEqual(engineVoice(3000, 1, DEFAULT_ENGINE));
    expect(engineVoice(3000, -1, DEFAULT_ENGINE)).toEqual(engineVoice(3000, 0, DEFAULT_ENGINE));
  });
  it("bounces on the rev limiter in the last 200 rpm under throttle only", () => {
    expect(engineVoice(6300, 1, DEFAULT_ENGINE).limiterDepth).toBe(0);
    expect(engineVoice(6400, 1, DEFAULT_ENGINE).limiterDepth).toBeCloseTo(0.5, 10);
    expect(engineVoice(6500, 0.4, DEFAULT_ENGINE).limiterDepth).toBe(1);
    expect(engineVoice(7000, 1, DEFAULT_ENGINE).limiterDepth).toBe(1);
    expect(engineVoice(6500, 0, DEFAULT_ENGINE).limiterDepth).toBe(0);
  });
});

describe("ignition", () => {
  it("cranks for 0.6 s at 300 rpm with the starter on", () => {
    expect(CRANK_SECONDS).toBe(0.6);
    expect(ignitionRpm(0, 850)).toBe(300);
    expect(ignitionRpm(0.59, 850)).toBe(300);
    expect(starterLevel(0)).toBe(1);
    expect(starterLevel(0.59)).toBe(1);
    expect(starterLevel(0.6)).toBe(0);
  });
  it("flares to 1.9 x idle 0.25 s after catching, then settles to idle", () => {
    expect(ignitionRpm(0.6, 850)).toBe(850);
    expect(ignitionRpm(0.85, 850)).toBeCloseTo(850 * 1.9, 6);
    expect(ignitionRpm(5, 850)).toBeCloseTo(850, 0);
    expect(ignitionRpm(1.2, 850)).toBeLessThan(ignitionRpm(0.85, 850));
  });
  it("is silent before the key turns (negative time)", () => {
    expect(ignitionRpm(-0.1, 850)).toBe(0);
    expect(starterLevel(-0.1)).toBe(0);
    expect(engineLevel(-0.1)).toBe(0);
  });
  it("is quiet while cranking and full once running", () => {
    expect(engineLevel(0.2)).toBe(0.3);
    expect(engineLevel(0.6)).toBe(1);
  });
});

it("uses an exhaust rumble at idle, a bright intake under load, and a darker overrun", () => {
  const idle = engineVoice(850, 0, DEFAULT_ENGINE);
  const pull = engineVoice(3500, 1, DEFAULT_ENGINE);
  const overrun = engineVoice(3500, 0, DEFAULT_ENGINE);
  expect(idle.exhaustGain).toBeCloseTo(0.11, 10);
  expect(idle.wobbleCents).toBe(12);
  expect(pull.intakeGain).toBeGreaterThan(0.1);
  expect(pull.exhaustCutoffHz).toBeGreaterThan(overrun.exhaustCutoffHz + 500);
  expect(overrun.lightGain).toBeGreaterThan(pull.lightGain);
});
