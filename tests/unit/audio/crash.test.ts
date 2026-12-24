// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-039: the crash of a thrown car sounds by its speed and distance.
import { describe, expect, it } from "vitest";
import { honkGain } from "../../../src/audio/bridge";
import {
  CRASH_LOUD,
  CRASH_QUIET,
  crashLevel,
  crashSound,
  hitLevel,
  louderHit,
} from "../../../src/audio/crash";

describe("crashLevel", () => {
  it("is silent below CRASH_QUIET and rises with the speed up to CRASH_LOUD", () => {
    expect([CRASH_QUIET, CRASH_LOUD]).toEqual([2, 100 / 3.6]);
    expect(crashLevel(1.99, 0)).toBe(0);
    expect(crashLevel(2, 0)).toBeCloseTo(2 / CRASH_LOUD, 12);
    expect(crashLevel(CRASH_LOUD / 2, 0)).toBeCloseTo(0.5, 12);
    expect(crashLevel(CRASH_LOUD, 0)).toBe(1);
    expect(crashLevel(60, 0)).toBe(1);
  });
  it("is quieter the farther from the player, as a honk", () => {
    expect(crashLevel(CRASH_LOUD, 40)).toBe(honkGain(40));
    expect(crashLevel(CRASH_LOUD / 2, 40)).toBeCloseTo(0.5 * honkGain(40), 12);
    expect(crashLevel(CRASH_LOUD, 10000)).toBe(0);
  });
});

describe("crashSound", () => {
  it("is a low thump with crunching metal noise for a hit", () => {
    expect(crashSound("metal", 1)).toEqual([
      { kind: "thump", at: 0, hz: 70, endHz: 40, peak: 0.6, decay: 0.25 },
      {
        kind: "burst",
        at: 0,
        type: "lowpass",
        hz: 260,
        q: 0.8,
        peak: 0.7,
        attack: 0.003,
        decay: 0.3,
      },
      {
        kind: "burst",
        at: 0.01,
        type: "bandpass",
        hz: 1400,
        q: 1.6,
        peak: 0.35,
        attack: 0.002,
        decay: 0.18,
      },
      {
        kind: "burst",
        at: 0.05,
        type: "bandpass",
        hz: 2600,
        q: 3,
        peak: 0.15,
        attack: 0.002,
        decay: 0.12,
      },
      {
        kind: "burst",
        at: 0.03,
        type: "highpass",
        hz: 4200,
        q: 0.8,
        peak: 0.08,
        attack: 0.001,
        decay: 0.25,
      },
    ]);
  });
  it("is a crack of three short snaps for wood and a soft rustle for leaves (REQ-059)", () => {
    const burst = (
      type: string,
      at: number,
      hz: number,
      q: number,
      peak: number,
      attack: number,
      decay: number,
    ) => ({ kind: "burst", at, type, hz, q, peak, attack, decay });
    expect(crashSound("wood", 1)).toEqual([
      { kind: "thump", at: 0, hz: 150, endHz: 75, peak: 0.45, decay: 0.09 },
      burst("bandpass", 0, 950, 1.6, 0.5, 0.001, 0.07),
      burst("bandpass", 0.04, 1700, 2.4, 0.35, 0.001, 0.05),
      burst("bandpass", 0.09, 1200, 2, 0.25, 0.001, 0.08),
    ]);
    expect(crashSound("leaves", 1)).toEqual([
      burst("highpass", 0, 2600, 0.6, 0.22, 0.015, 0.3),
      burst("bandpass", 0.04, 1900, 0.8, 0.18, 0.03, 0.4),
    ]);
  });
  it("is a soft, short thump for a baton and two blows for the whistle (REQ-061)", () => {
    expect(crashSound("baton", 1)).toEqual([
      { kind: "thump", at: 0, hz: 210, endHz: 90, peak: 0.4, decay: 0.11 },
      {
        ...{ kind: "burst", at: 0, type: "lowpass", hz: 420, q: 0.8 },
        ...{ peak: 0.3, attack: 0.004, decay: 0.09 },
      },
    ]);
    const whistle = crashSound("whistle", 1);
    expect(whistle.map(({ at }) => at)).toEqual([0, 0, 0, 0.36, 0.36]);
    // All of it lies near 2.3 kHz and is quieter than any crash.
    for (const { hz, peak } of whistle) {
      expect(hz).toBeGreaterThan(2300);
      expect(hz).toBeLessThan(2400);
      expect(peak).toBe(0.12);
    }
  });
  it("is a dull thud for a landing and a bright tinkle for glass", () => {
    expect(crashSound("ground", 1)).toEqual([
      { kind: "thump", at: 0, hz: 55, endHz: 35, peak: 0.7, decay: 0.3 },
      {
        kind: "burst",
        at: 0,
        type: "lowpass",
        hz: 180,
        q: 0.7,
        peak: 0.6,
        attack: 0.004,
        decay: 0.35,
      },
      {
        kind: "burst",
        at: 0.02,
        type: "bandpass",
        hz: 900,
        q: 1.2,
        peak: 0.2,
        attack: 0.003,
        decay: 0.15,
      },
    ]);
    expect(crashSound("glass", 1)).toEqual([
      {
        kind: "burst",
        at: 0,
        type: "highpass",
        hz: 3800,
        q: 0.9,
        peak: 0.2,
        attack: 0.001,
        decay: 0.08,
      },
      {
        kind: "burst",
        at: 0.03,
        type: "bandpass",
        hz: 5200,
        q: 4,
        peak: 0.12,
        attack: 0.001,
        decay: 0.2,
      },
      {
        kind: "burst",
        at: 0.09,
        type: "bandpass",
        hz: 6800,
        q: 5,
        peak: 0.07,
        attack: 0.001,
        decay: 0.25,
      },
    ]);
  });
  it("scales every peak by the level, up to 1, and is empty when silent", () => {
    const half = crashSound("metal", 0.5);
    const full = crashSound("metal", 1);
    expect(half.map(({ peak }) => peak)).toEqual(full.map(({ peak }) => peak / 2));
    expect(crashSound("metal", 2)).toEqual(full);
    expect(crashSound("metal", 0)).toEqual([]);
    expect(crashSound("glass", -1)).toEqual([]);
  });
});

describe("one crash per hit (REQ-039 with REQ-042)", () => {
  const impact = (speed: number) => ({ source: "impact", speed }) as const;
  const metal = (level: number) => ({ source: "crash", kind: "metal", level }) as const;

  it("measures the car's impact on the crash scale: full from 30 m/s", () => {
    expect(hitLevel(impact(0))).toBe(0);
    expect(hitLevel(impact(15))).toBe(0.5);
    expect(hitLevel(impact(30))).toBe(1);
    expect(hitLevel(impact(45))).toBe(1);
    expect(hitLevel(metal(0.4))).toBe(0.4);
  });

  it("keeps the louder of two voices of one hit, whichever came first", () => {
    expect(louderHit(undefined, metal(0.4))).toEqual(metal(0.4));
    expect(louderHit(metal(0.4), impact(15))).toEqual(impact(15));
    expect(louderHit(impact(15), metal(0.4))).toEqual(impact(15));
    expect(louderHit(metal(0.6), impact(15))).toEqual(metal(0.6));
    expect(louderHit(impact(15), metal(0.6))).toEqual(metal(0.6));
    expect(louderHit(metal(0.2), metal(0.3))).toEqual(metal(0.3));
  });

  it("gives a tie to the impact of the player's car", () => {
    expect(louderHit(metal(0.5), impact(15))).toEqual(impact(15));
    expect(louderHit(impact(15), metal(0.5))).toEqual(impact(15));
    expect(louderHit(metal(0.5), metal(0.5))).toEqual(metal(0.5));
  });
});
