// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-056: the buggy jumps over kerbs, and stays on the ground on a slope of any length.
import { describe, expect, it } from "vitest";
import { createBuggyModel } from "../../../src/car/buggy";
import { buggy } from "../../../src/car/spec";

const DT = 1 / 60;
type Ground = (x: number, z: number) => number;

/**
 * Drives the buggy along +z over the ground, drawn once per `steps` fixed steps. Each frame has the
 * height of the body over the start, and the lift of the wheel that is nearest to the ground.
 */
function drive(ground: Ground, kmh: number, { steps = 1, seconds = 2 } = {}) {
  const model = createBuggyModel();
  const speed = kmh / 3.6;
  let car = { x: 0, z: 0, heading: 0, speed, steerAngle: 0 };
  model.place(car, ground, 0);
  const height = () => model.root.position.y + model.body.position.y;
  const rest = height();
  const frames: { body: number; lift: number }[] = [];
  for (let step = 1; step <= Math.round(seconds * 60); step++) {
    car = { ...car, z: car.z + speed * DT };
    model.ride?.(car, ground);
    if (step % steps !== 0) continue;
    model.place(car, ground, steps * DT);
    const lifts = model.wheels.map(({ steering: { position } }) => {
      const hub = model.root.position.y + position.y - buggy.wheelRadius;
      return hub - ground(position.x, car.z + position.z);
    });
    frames.push({ body: height() - rest, lift: Math.min(...lifts) });
  }
  const highest = (key: "body" | "lift") => Math.max(...frames.map((frame) => frame[key]));
  return { frames, body: highest("body"), lift: highest("lift") };
}

const kerb: Ground = (_x, z) => (z > 5 ? 0.12 : 0);
const slope =
  (rise: number, from = 5): Ground =>
  (_x, z) =>
    rise * Math.max(0, z - from);

describe("the buggy at a kerb", () => {
  it("leaves the ground at 50 km/h and only rolls up at walking speed", () => {
    const [slow, fast] = [drive(kerb, 6, { seconds: 8 }), drive(kerb, 50)];
    expect(slow.lift).toBeLessThan(0.01);
    expect(fast.lift).toBeGreaterThan(0.03);
    expect(fast.body).toBeGreaterThan(slow.body + 0.08);
    // It is a hop, not a flight.
    expect(fast.body).toBeLessThan(0.6);
  });

  it.each([30, 60])("jumps the same at %i km/h with 60, 30 and 15 frames per second", (kmh) => {
    const smooth = drive(kerb, kmh).frames;
    expect(Math.max(...smooth.map(({ body }) => body))).toBeGreaterThan(0.15);
    for (const steps of [2, 4]) {
      const { frames } = drive(kerb, kmh, { steps });
      expect(frames).toHaveLength(120 / steps);
      frames.forEach((frame, index) => {
        const same = smooth[(index + 1) * steps - 1];
        expect(frame.body).toBeCloseTo(same?.body ?? NaN, 9);
        expect(frame.lift).toBeCloseTo(same?.lift ?? NaN, 9);
      });
    }
  });
});

describe("a buggy that was put somewhere else", () => {
  it("rests there on its springs and does not jump, whatever is on the way", () => {
    const model = createBuggyModel();
    const ground: Ground = (_x, z) => (z > 50 ? 7 : 0);
    const at = (z: number) => ({ x: 0, z, heading: 0, speed: 15, steerAngle: 0 });
    model.place(at(0), ground, 0);
    model.ride?.(at(0), ground);
    const rest = model.body.position.y;
    model.ride?.(at(100), ground);
    model.place(at(100), ground, DT);
    expect(model.root.position.y).toBe(7);
    expect(model.body.position.y).toBeCloseTo(rest, 9);
  });
});

describe("the buggy on a long slope", () => {
  it.each([
    [0.25, 80],
    [0.4, 30],
    [0.4, 50],
    [0.4, 80],
    [0.65, 60],
  ])("keeps its wheels on a slope of %f at %i km/h, also at its foot", (rise, kmh) => {
    const { lift } = drive(slope(rise), kmh, { seconds: 5 });
    expect(lift).toBeLessThan(0.01);
  });
});
