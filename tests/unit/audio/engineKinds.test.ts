// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-042: each kind of engine has a sound of its own, and every vehicle the one that fits it.
import { statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { carAudioOptions } from "../../../src/audio/bridge";
import { LOOP_PAD, loopMix } from "../../../src/audio/carSounds";
import {
  LOOP_RATE,
  RECORDED,
  engineKind,
  engineTimbre,
  popsOffGas,
  recordedRpm,
} from "../../../src/audio/engineKinds";
import { bus } from "../../../src/car/busSpec";
import { buggy, redHatchback, tank } from "../../../src/car/spec";
import { TAKEN_TYPES, specOfType } from "../../../src/car/takenSpecs";

const vehicles = [redHatchback, buggy, tank, bus, ...TAKEN_TYPES.map(specOfType)];
const bytes = (file: string) =>
  statSync(new URL(`../../../web/public/${file}`, import.meta.url)).size;

describe("the loop table", () => {
  it("has the engine speeds of each kind from idle up", () => {
    const speeds = Object.entries(RECORDED).map(([kind, { loops }]) => [
      kind,
      loops.map(({ rpm }) => Math.round(rpm)),
    ]);
    expect(Object.fromEntries(speeds)).toEqual({
      compact: [933, 1793, 2697, 4045, 5275, 6273],
      small: [783, 1446, 2455, 4000, 5727],
      sports: [1143, 2791, 4000, 6897],
      diesel: [847, 1446, 2207, 4186],
      bus: [690, 1077, 1793],
    });
  });

  it("names the shipped files, each with whole engine cycles and wrapped ends", () => {
    for (const { file, rpm, cycles, seconds } of Object.values(RECORDED).flatMap(
      ({ loops }) => loops,
    )) {
      const length = Math.round(seconds * LOOP_RATE);
      expect(rpm).toBeCloseTo((cycles * 120) / seconds, 9);
      // Whole samples also at 44.1 and 48 kHz, so that the seam stays exact in the browser.
      for (const samples of [length, LOOP_PAD]) expect(samples % 160).toBe(0);
      // The name says the engine speed within 1 %.
      expect(Math.abs(rpm / Number(/\d+/.exec(file)?.[0]) - 1)).toBeLessThan(0.01);
      // A WAV header of 44 bytes, then two bytes for each sample.
      expect(bytes(file), file).toBe(44 + 2 * (length + 2 * LOOP_PAD));
    }
  });

  it("loads at most 200 kB for the first vehicle and 170 kB for another engine", () => {
    const sizes = Object.entries(RECORDED).map(([kind, { loops, release }]) => {
      const files = [...loops.map(({ file }) => file), ...(release ? [release] : [])];
      return [kind, files.reduce((all, file) => all + bytes(file), 0)] as const;
    });
    for (const [kind, size] of sizes) {
      expect(size, kind).toBeLessThanOrEqual(kind === "compact" ? 200_000 : 170_000);
    }
  });
});

describe("the engine of a vehicle", () => {
  it("fits each own vehicle, each type of the street and the police car", () => {
    expect([redHatchback, buggy, tank, bus].map(kindOf)).toEqual([
      ...["compact", "compact", "bus", "bus"],
    ]);
    // Hatchback, saloon, estate, van, small car, SUV, delivery van, taxi, the two larger vans,
    // tiny car, police.
    expect(TAKEN_TYPES.map((type) => kindOf(specOfType(type)))).toEqual([
      ...[
        "small",
        "sports",
        "compact",
        "diesel",
        "small",
        "diesel",
        "diesel",
        "electric",
        "diesel",
        "diesel",
        "small",
        "sports",
      ],
    ]);
  });

  it("is plain for the car, rough for the buggy, and the big diesel, deeper, for the tank", () => {
    expect(engineTimbre(4)).toEqual({ pitch: 1, bright: 1, rough: 0, lever: 1 });
    expect(engineTimbre(2)).toEqual({ pitch: 1, bright: 1.3, rough: 0.6, lever: 1.15 });
    expect(engineTimbre(12)).toEqual({
      ...{ kind: "bus", pitch: 0.8, bright: 0.6, rough: 0.3, lever: 0.7 },
    });
  });

  it("pops off the gas only with petrol", () => {
    const kinds = ["compact", "small", "sports", "diesel", "bus", "electric"] as const;
    expect(kinds.filter(popsOffGas)).toEqual(["compact", "small", "sports"]);
  });

  it.each(
    vehicles.filter((spec) => kindOf(spec) !== "electric").map((spec, i) => [i, spec] as const),
  )(
    "never plays a loop at half its level or more far from its recorded speed: %i",
    (_, vehicle) => {
      const { engine } = carAudioOptions(vehicle);
      for (let rpm = engine.idleRpm; rpm <= engine.redlineRpm; rpm += 25) {
        const { rates, gains } = loopMix(rpm, 1, engine);
        rates.forEach((rate, i) => {
          if ((gains[i] as number) < 0.5) return;
          expect(rate).toBeGreaterThan(0.57);
          expect(rate).toBeLessThan(1.75);
        });
      }
    },
  );
});

describe("the engine speed of a recording", () => {
  const spec = { idleRpm: 900, redlineRpm: 6800 };
  it("is that of the game for the red car", () => {
    expect(recordedRpm(2345, spec, RECORDED.compact)).toBe(2345);
  });
  it("goes from the idle to the redline of the recorded engine", () => {
    const diesel = (rpm: number) => recordedRpm(rpm, spec, { span: [850, 4500] });
    expect(diesel(900)).toBeCloseTo(850, 9);
    expect(diesel(6800)).toBeCloseTo(4500, 9);
    expect([diesel(0), diesel(-5)]).toEqual([0, 0]);
    // The same drop at a gear change, wherever it is.
    expect(diesel(6000) / diesel(4000)).toBeCloseTo(diesel(3000) / diesel(2000), 9);
    expect(diesel(6000) / diesel(4000)).toBeGreaterThan(1.3);
  });
});

function kindOf({ cylinders, sound }: (typeof vehicles)[number]) {
  return engineKind({ cylinders, ...(sound && { timbre: sound }) });
}
