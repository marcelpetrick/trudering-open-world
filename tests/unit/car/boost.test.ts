// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-085: the charge of the boost: 5 s to empty, 20 s to full, and when it may start.
import { describe, expect, it } from "vitest";
import {
  BOOST,
  boostedAcceleration,
  boostReading,
  canBoost,
  FULL_BOOST,
  restBoost,
  stepBoost,
  type BoostState,
} from "../../../src/car/boost";
import type { CarInput, CarState } from "../../../src/car/physics";

/** Runs some steps and counts those with boost. */
function run(state: BoostState, steps: number, held: boolean, can = true) {
  let active = 0;
  for (let step = 0; step < steps; step++) {
    state = stepBoost(state, held, can);
    if (state.active) active += 1;
  }
  return { state, active };
}
const at = (charge: number): BoostState => ({ charge, active: false, locked: false });

describe("REQ-104 the charge of a vehicle that nobody drives", () => {
  it("is that of so many steps without the key", () => {
    const { state } = run(FULL_BOOST, 300, true);
    expect(restBoost(state, 0)).toBe(state);
    expect(restBoost(state, -1)).toBe(state);
    for (const steps of [1, 700, 1200, 5000])
      expect(restBoost(state, steps)).toEqual(run(state, steps, false).state);
  });
});

describe("REQ-085 the charge", () => {
  it("lasts for exactly 300 steps (5 s), and holding on starts nothing new", () => {
    const { state, active } = run(FULL_BOOST, 300, true);
    expect(active).toBe(300);
    expect(state).toEqual({ charge: 0, active: true, locked: true });
    const on = run(state, 1200, true);
    expect(on.active).toBe(0);
    expect(on.state).toEqual({ charge: BOOST.full, active: false, locked: true });
  });

  it("is full again 1,200 steps (20 s) after it was empty, not one earlier", () => {
    const { state: empty } = run(FULL_BOOST, 300, true);
    expect(run(empty, 1199, false).state.charge).toBe(BOOST.full - 1);
    expect(run(empty, 1200, false).state).toEqual(FULL_BOOST);
    expect(run(empty, 5000, false).state).toEqual(FULL_BOOST);
  });

  it("gets a burst of 1 s back in 4 s", () => {
    const { state } = run(FULL_BOOST, 60, true);
    expect(run(state, 239, false).state.charge).toBe(BOOST.full - 1);
    expect(run(state, 240, false).state).toEqual(FULL_BOOST);
  });

  it("starts from 5 % on, and a running boost goes on below that", () => {
    expect(stepBoost(at(BOOST.least - 1), true, true)).toMatchObject({ active: false });
    expect(run(at(BOOST.least), 100, true).active).toBe(15);
  });

  it("starts again after empty only when the key was let go", () => {
    const { state } = run(run(FULL_BOOST, 300, true).state, 600, true);
    expect(stepBoost(state, true, true).active).toBe(false);
    expect(stepBoost(stepBoost(state, false, true), true, true).active).toBe(true);
  });

  it("recharges while the vehicle cannot boost, and goes on when it can again", () => {
    const { state } = run(FULL_BOOST, 60, true);
    const flying = run(state, 40, true, false);
    expect(flying.active).toBe(0);
    expect(flying.state.charge).toBe(state.charge + 40);
    expect(stepBoost(flying.state, true, true).active).toBe(true);
  });

  it("makes no new object while nothing changes", () => {
    expect(stepBoost(FULL_BOOST, false, true)).toBe(FULL_BOOST);
  });

  it("tells the gauge its share, and when it is active or empty", () => {
    const active = run(FULL_BOOST, 150, true).state;
    expect(boostReading(active)).toEqual({ share: 0.5, state: "active" });
    expect(boostReading(FULL_BOOST)).toEqual({ share: 1, state: "ready" });
    expect(boostReading(at(BOOST.least - 1)).state).toBe("empty");
    expect(boostReading(at(BOOST.least)).state).toBe("ready");
    const used = run(active, 151, true).state;
    expect(boostReading(run(used, 600, true).state).state).toBe("empty");
  });
});

it("REQ-085 only a driven vehicle on its wheels, in a forward gear and on the gas can boost", () => {
  const car: CarState = { x: 0, z: 0, heading: 0, speed: 10, steerAngle: 0 };
  const gas: CarInput = { throttle: 1, steer: 0, brake: false, handbrake: false };
  const drive = { gear: -1, gearTime: 0, shiftTime: 0, rpm: 900, braking: false };
  const flight = { y: 1, climb: 0, above: 1, top: 1, seconds: 0, length: 0 };
  expect(canBoost(car, gas, true)).toBe(true);
  expect(canBoost({ ...car, drive: { ...drive, gear: 2 } }, gas, true)).toBe(true);
  expect(canBoost(car, { ...gas, throttle: 0.1 }, true)).toBe(true);
  expect(canBoost(car, gas, false)).toBe(false);
  expect(canBoost(car, { ...gas, throttle: 0.09 }, true)).toBe(false);
  expect(canBoost(car, { ...gas, throttle: NaN }, true)).toBe(false);
  expect(canBoost(car, { ...gas, brake: true }, true)).toBe(false);
  expect(canBoost(car, { ...gas, handbrake: true }, true)).toBe(false);
  expect(canBoost({ ...car, drive }, gas, true)).toBe(false);
  expect(canBoost({ ...car, flight }, gas, true)).toBe(false);
});

it("REQ-085 the boost is five times the acceleration, up to what the tyres hold", () => {
  expect(boostedAcceleration(1.5, 10)).toBe(7.5);
  expect(boostedAcceleration(4, 10)).toBe(10);
  // It never takes away what the vehicle has, and it does not push against a resistance.
  expect(boostedAcceleration(4, 3)).toBe(4);
  expect(boostedAcceleration(-1, 10)).toBe(-1);
  expect(boostedAcceleration(0, 10)).toBe(0);
});
