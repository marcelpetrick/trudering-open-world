// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-064, A-63: what the speedometer shows: the scales, the angles, the reading and the needle.
import { describe, expect, it } from "vitest";
import type { CarState } from "../../../src/car/physics";
import { VEHICLES, buggy, redHatchback, tank, vehicleSpec } from "../../../src/car/spec";
import { takenSpec } from "../../../src/car/taken";
import { TAKEN_TYPES } from "../../../src/car/takenSpecs";
import { RED_CAR } from "../../../src/cars/carShapes";
import { FAST_SPEED } from "../../../src/plane/flight";
import {
  PLANE_SCALE,
  SWEEP,
  approach,
  dialAngle,
  dialMarks,
  readGauge,
  vehicleScale,
} from "../../../src/ui/speedoGauge";

const car = (speed: number, gear?: number, rpm = 2000): Pick<CarState, "speed" | "drive"> => ({
  speed,
  ...(gear !== undefined && {
    drive: { gear, rpm, gearTime: 0, shiftTime: 0, braking: false },
  }),
});

describe("the scales (REQ-064)", () => {
  it("fit the top speed and the engine of each vehicle", () => {
    expect(VEHICLES.map((spec) => vehicleScale(spec.id))).toEqual([
      { max: 220, step: 20, limit: 50, engine: { max: 7000, red: 6400 } },
      { max: 160, step: 20, limit: 50, engine: { max: 7000, red: 5800 } },
      { max: 80, step: 10, limit: 50, engine: { max: 3000, red: 2400 } },
      { max: 100, step: 20, limit: 50, engine: { max: 3000, red: 2350 } },
      { max: 40, step: 5 },
    ]);
    for (const { id, maxSpeed, boostSpeed = maxSpeed, redlineRpm } of VEHICLES) {
      const { max, engine } = vehicleScale(id);
      expect(max).toBeGreaterThanOrEqual(boostSpeed * 3.6 * 1.05);
      if (engine) expect(engine.max).toBeGreaterThanOrEqual(redlineRpm);
    }
  });

  it("REQ-098 fit each car of the street, and stay the same object from picture to picture", () => {
    const scaleOf = (spec: ReturnType<typeof takenSpec>) =>
      readGauge("car", car(10), spec, undefined)?.scale;
    const scales = TAKEN_TYPES.map((type) => scaleOf(takenSpec(type)));
    expect(scales.map((scale) => scale?.max)).toEqual([
      200, 240, 220, 180, 180, 200, 160, 200, 160, 140, 180, 260,
    ]);
    expect(TAKEN_TYPES.map((type) => scaleOf(takenSpec(type)))).toEqual(scales);
    expect(scaleOf(takenSpec("police"))).toBe(scales.at(-1));
    expect(scaleOf(redHatchback)).toBe(vehicleScale("hatchback"));
  });

  it("REQ-103 are those of the menu in a red car, a buggy and a bus of the traffic", () => {
    const ids = ["hatchback", "buggy", "bus"] as const;
    const scales = ids.map(
      (_, i) => readGauge("car", car(10), takenSpec(RED_CAR + i), undefined)?.scale,
    );
    ids.forEach((id, i) => {
      expect(scales[i]).toBe(vehicleScale(id));
    });
  });

  it("has one of its own for the airplane, without a town limit and an engine", () => {
    expect(PLANE_SCALE).toEqual({ max: 220, step: 20, air: true });
    // The fastest climb at full speed.
    expect(Math.hypot(FAST_SPEED, 18) * 3.6).toBeLessThan(PLANE_SCALE.max);
  });

  it("turns from the lower left over the top to the lower right and stops at both ends", () => {
    expect(SWEEP).toBe(270);
    expect(dialAngle(0, 220)).toBe(-135);
    expect(dialAngle(110, 220)).toBe(0);
    expect(dialAngle(220, 220)).toBe(135);
    expect(dialAngle(300, 220)).toBe(135);
    expect(dialAngle(-5, 220)).toBe(-135);
  });
});

describe("the marks (REQ-064)", () => {
  const labels = (marks: ReturnType<typeof dialMarks>) =>
    marks.flatMap(({ value, label }) => (label ? [value] : []));

  it("puts a long mark at each step, a short one between, and the town limit in red", () => {
    const marks = dialMarks(vehicleScale("tank"), 1, 0);
    expect(marks.map(({ value }) => value)).toEqual([
      0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80,
    ]);
    expect(marks.filter(({ long }) => long).map(({ value }) => value)).toEqual([
      0, 10, 20, 30, 40, 50, 60, 70, 80,
    ]);
    expect(marks.filter(({ red }) => red).map(({ value }) => value)).toEqual([50]);
    expect(labels(marks)).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80]);
  });

  it("adds the limit between two marks, and numbers too close to it give way", () => {
    const { max, step } = vehicleScale("hatchback");
    const marks = dialMarks(vehicleScale("hatchback"), 1, 15);
    expect(marks.map(({ value }) => value)).toEqual(
      Array.from({ length: (2 * max) / step + 1 }, (_, index) => (index * step) / 2),
    );
    expect(marks.find(({ value }) => value === 50)).toEqual({
      value: 50,
      long: true,
      red: true,
      label: true,
    });
    // 10 km/h are 12.3 degrees on this scale, less than the 15 that a number needs.
    expect(labels(marks)).toEqual([0, 20, 50, 80, 100, 120, 140, 160, 180, 200, 220]);
    // On the scale of the buggy they are 16.9 degrees.
    expect(labels(dialMarks(vehicleScale("buggy"), 1, 15))).toEqual([
      0, 20, 40, 50, 60, 80, 100, 120, 140, 160,
    ]);
  });

  it("has numbers at every second long mark on a small dial", () => {
    expect(labels(dialMarks(vehicleScale("hatchback"), 2, 27))).toEqual([0, 50, 80, 120, 160, 200]);
    expect(labels(dialMarks(vehicleScale("tank"), 2, 27))).toEqual([0, 20, 40, 50, 60, 80]);
  });

  it("has no red mark for the airplane", () => {
    const marks = dialMarks(PLANE_SCALE, 1, 15);
    expect(marks.some(({ red }) => red)).toBe(false);
    expect(labels(marks)).toEqual([0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220]);
  });
});

describe("readGauge (REQ-064)", () => {
  it("shows the speed, the gear and the engine speed of the vehicle", () => {
    expect(readGauge("car", car(50 / 3.6, 3, 2500), buggy, undefined)).toEqual({
      scale: vehicleScale("buggy"),
      speed: 50,
      gear: "3",
      rpm: 2500,
    });
    // A vehicle that has not moved yet stands in first gear at idle.
    expect(readGauge("car", car(0), tank, undefined)).toEqual({
      scale: vehicleScale("tank"),
      speed: 0,
      gear: "1",
      rpm: 700,
    });
  });

  it("shows only the speed of the bicycle, which has neither gears nor an engine (REQ-093)", () => {
    expect(readGauge("car", car(5, 1, 60), vehicleSpec("bicycle"), undefined)).toEqual({
      scale: { max: 40, step: 5 },
      speed: 18,
    });
  });

  it("shows a positive speed and R in reverse", () => {
    const back = readGauge("car", car(-4, -1), redHatchback, undefined);
    expect(back?.speed).toBeCloseTo(14.4, 9);
    expect(back?.gear).toBe("R");
    // Reverse gear is in, and the car still stands.
    expect(readGauge("car", car(0, -1), redHatchback, undefined)?.gear).toBe("R");
    // It slides backwards with a forward gear in, after a spin.
    expect(readGauge("car", car(-0.6, 1), redHatchback, undefined)?.gear).toBe("R");
    expect(readGauge("car", car(-0.4, 1), redHatchback, undefined)?.gear).toBe("1");
  });

  it("stands still below half a km/h, so nothing trembles at rest", () => {
    expect(readGauge("car", car(0.13, 1), redHatchback, undefined)?.speed).toBe(0);
    expect(readGauge("car", car(0.15, 1), redHatchback, undefined)?.speed).toBeCloseTo(0.54, 9);
  });

  it("shows the airspeed with climb and slip in the airplane", () => {
    expect(readGauge("plane", car(20, 3), redHatchback, { vx: 2, vy: 3, vz: 6 })).toEqual({
      scale: PLANE_SCALE,
      speed: 7 * 3.6,
    });
  });

  it("shows nothing on foot, on the pogo stick and at the picnic", () => {
    for (const state of ["foot", "pogo", "picnic"] as const)
      expect(readGauge(state, car(5, 1), redHatchback, undefined)).toBeUndefined();
  });
});

describe("approach: the damped needle (REQ-064)", () => {
  const STEP = 1 / 60;

  it("follows a change without a jump and without swinging past it", () => {
    let shown = 0;
    let last = 0;
    for (let step = 0; step < 60; step++) {
      shown = approach(shown, 10, STEP);
      expect(shown).toBeGreaterThanOrEqual(last);
      expect(shown).toBeLessThanOrEqual(10);
      if (step === 0) expect(shown).toBeLessThan(2.5);
      last = shown;
    }
    expect(shown).toBe(10);
  });

  it("lags less than 4 km/h behind the hardest braking", () => {
    let speed = 200;
    let shown = 200;
    while (speed > 100) {
      speed -= redHatchback.brakeDecel * 3.6 * STEP;
      shown = approach(shown, speed, STEP);
      expect(shown - speed).toBeGreaterThan(0);
      expect(shown - speed).toBeLessThan(4);
    }
  });

  it("falls at once in a crash: more than brakes can do", () => {
    expect(approach(120, 60, STEP)).toBe(60);
    expect(approach(50, 0, STEP)).toBe(0);
    // A slow frame of 0.1 s under full brakes is no crash.
    expect(approach(120, 120 - redHatchback.brakeDecel * 3.6 * 0.1, 0.1)).toBeGreaterThan(117);
    // A fast rise is no crash either.
    expect(approach(0, 60, STEP)).toBeLessThan(20);
  });

  it("does not move while the game stands still", () => {
    expect(approach(30, 31, 0)).toBe(30);
  });
});
