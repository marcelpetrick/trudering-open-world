// SPDX-License-Identifier: GPL-3.0-or-later
// Body motion on top of the planted feet: bob, lean, arm swing, bank, gaze and breathing.
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createCharacter } from "../../../src/character";
import { gaitSwing } from "../../../src/game/walker";
import {
  IDLE,
  RUN_KEYS,
  WALK_KEYS,
  contacts,
  placeFigure,
  simulate,
  type Sample,
} from "./simulate";

const walking = simulate([{ input: WALK_KEYS, seconds: 5 }]).samples;
const running = simulate([{ input: RUN_KEYS, seconds: 5 }]).samples;
const standing = simulate([{ input: IDLE, seconds: 8 }]).samples;
const steady = (samples: Sample[]) => samples.filter(({ time }) => time > 1.5);
const pose = (sample: Sample) => gaitSwing(sample.state.stride, sample.state.speed);
const range = (values: number[]) => Math.max(...values) - Math.min(...values);
/** Forward tilt of the chest: pelvis, spine and chest pitch together. */
const tilt = (sample: Sample) => {
  const { pelvis, spine, chest } = pose(sample);
  return pelvis.pitch + spine.pitch + chest.pitch;
};
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

describe("body bob and lean", () => {
  it("bobs the hips 2 to 8 cm per step while walking and 3 to 10 cm while running", () => {
    const walk = range(steady(walking).map((s) => pose(s).pelvis.y));
    const run = range(steady(running).map((s) => pose(s).pelvis.y));
    console.log(`hip bob: walk ${(walk * 100).toFixed(1)} cm, run ${(run * 100).toFixed(1)} cm`);
    expect(walk).toBeGreaterThan(0.02);
    expect(walk).toBeLessThan(0.08);
    expect(run).toBeGreaterThan(0.03);
    expect(run).toBeLessThan(0.1);
    // REQ-043: the run bounces more than the walk, highest in the flight.
    expect(run).toBeGreaterThan(walk);
  });
  // A smooth bob bends its path by about 1 mm (walk) to 3 mm (run) per step²; a pop bends it by
  // the size of the pop. The bend is the second difference of the hip height.
  it("moves the hips without pops: the path bends under 5 mm per step² at steady walk and run", () => {
    for (const samples of [walking, running]) {
      const y = steady(samples).map((s) => pose(s).pelvis.y);
      const bends = y
        .slice(2)
        .map((next, i) => Math.abs(next - 2 * (y[i + 1] as number) + (y[i] as number)));
      console.log(`largest hip bend ${(Math.max(...bends) * 1000).toFixed(1)} mm`);
      expect(Math.max(...bends)).toBeLessThan(0.005);
    }
  });
  it("leans forward a little when walking and clearly when running, and stands upright", () => {
    const idle = mean(steady(standing).map(tilt));
    const walk = mean(steady(walking).map(tilt));
    const run = mean(steady(running).map(tilt));
    expect(Math.abs(idle)).toBeLessThan(0.02);
    expect(walk).toBeGreaterThan(0.03);
    expect(run).toBeGreaterThan(walk + 0.1);
  });
  it("leans further forward while speeding up", () => {
    const start = walking.filter(({ time }) => time < 0.3).map(tilt);
    expect(Math.max(...start)).toBeGreaterThan(mean(steady(walking).map(tilt)) + 0.03);
  });
});

describe("arm swing", () => {
  it("swings each arm against its leg: the right hand is ahead when the left heel lands", () => {
    const figure = createCharacter();
    const strikes = contacts(walking, "heel", 0, 1.5).map(({ start }) => start);
    expect(strikes.length).toBeGreaterThan(2);
    for (const time of strikes) {
      const sample = walking.find((s) => s.time === time) as Sample;
      placeFigure(figure, sample.state);
      const ahead = (i: 0 | 1) =>
        figure.group.worldToLocal(figure.rig.arms[i].fore.localToWorld(new Vector3(0, -0.28, 0))).z;
      expect(ahead(1)).toBeGreaterThan(0.1);
      expect(ahead(0)).toBeLessThan(0);
    }
  });
  it("bends the elbows much more when running", () => {
    const elbow = (samples: Sample[]) => mean(steady(samples).map((s) => pose(s).arms[0].elbow));
    expect(elbow(running)).toBeGreaterThan(elbow(walking) + 0.8);
  });
});

describe("turning", () => {
  const circle = steady(simulate([{ input: RUN_KEYS, seconds: 5, yaw: (t) => t }]).samples);
  it("banks into a left turn by at most 8°", () => {
    const rolls = circle.map((s) => s.state.stride.turnRate).filter((rate) => rate > 0.5);
    expect(rolls.length).toBe(circle.length);
    const banks = circle.map(
      (s) => pose(s).pelvis.roll - pose({ ...s, state: { ...s.state, speed: 0 } }).pelvis.roll,
    );
    expect(Math.max(...banks)).toBeLessThan(0);
    expect(Math.min(...banks)).toBeGreaterThanOrEqual((-8 * Math.PI) / 180 - 1e-12);
  });
  it("keeps the gaze on the way ahead: the head turns less than 4° from the heading", () => {
    const figure = createCharacter();
    for (const sample of [...steady(walking), ...steady(running)]) {
      placeFigure(figure, sample.state);
      const look = new Vector3(0, 0, 1).transformDirection(figure.rig.head.matrixWorld);
      const off = Math.atan2(look.x, look.z) - sample.state.heading;
      expect(Math.abs(off)).toBeLessThan((4 * Math.PI) / 180);
    }
  });
});

describe("idle breathing", () => {
  it("breathes: the chest and the hips move slowly while standing", () => {
    const chest = steady(standing).map((s) => pose(s).chest.pitch);
    const hips = steady(standing).map((s) => pose(s).pelvis.y);
    expect(range(chest)).toBeGreaterThan(0.02);
    expect(range(chest)).toBeLessThan(0.03);
    expect(range(hips)).toBeGreaterThan(0.005);
    expect(range(hips)).toBeLessThan(0.01);
  });
  it("keeps the standing feet in place", () => {
    for (const i of [0, 1] as const) {
      const found = contacts(standing, "heel", i, 0.1);
      expect(found).toHaveLength(1);
      expect(found[0]?.slide).toBeCloseTo(0, 9);
    }
  });
});
