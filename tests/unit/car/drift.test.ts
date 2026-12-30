// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-066: the handbrake breaks the tail loose, gas and opposite steering hold the slide, and
// letting go ends it. The limits are the ones of the drift table in docs/tech.md B9.
import { describe, expect, test } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import {
  stepCar,
  surfaceGrip,
  surfaceTraction,
  type CarInput,
  type CarState,
} from "../../../src/car/physics";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { buggy, redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { carInput } from "../../../src/game/input";
import type { RoadSurface } from "../../../src/roads/height";
import { holding } from "../game/players";

const DEG = Math.PI / 180;
const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const at = (kmh: number): CarState => ({
  x: 0,
  z: 0,
  heading: 0,
  speed: kmh / 3.6,
  steerAngle: 0,
});
const slip = (car: CarState) => (car.tyres?.slipAngle ?? 0) / DEG;
const last = (states: readonly CarState[]) => states.at(-1) as CarState;
type Part = readonly [ticks: number, input: Partial<CarInput>];

/** Every state of a drive; each part holds one input for some ticks. */
function drive(
  start: CarState,
  parts: readonly Part[],
  spec: VehicleSpec = redHatchback,
  surface: RoadSurface = "carriageway",
): CarState[] {
  const states = [start];
  for (const [ticks, input] of parts) {
    for (let tick = 0; tick < ticks; tick++) {
      states.push(
        stepCar(
          last(states),
          { ...idle, ...input },
          spec,
          surfaceTraction(surface, spec),
          0,
          surfaceGrip(surface, spec),
        ),
      );
    }
  }
  return states;
}

/** A light turn to the left for 0.3 s, then 1 s with the handbrake. */
const swing: readonly Part[] = [
  [20, { steer: 0.3, throttle: 0.5 }],
  [60, { steer: 0.3, handbrake: true }],
];
const hold = { throttle: 1, steer: -1 };

describe("the handbrake breaks the tail loose", () => {
  test("a light turn and 1 s of handbrake at 90 km/h: a slide of 25 to 50 degrees, no spin", () => {
    const states = drive(at(90), swing);
    expect(slip(last(states))).toBeGreaterThan(25);
    expect(slip(last(states))).toBeLessThan(50);
    // The car yaws faster than its path turns.
    expect(last(states).heading / DEG).toBeGreaterThan(30);
  });

  test("the tail is loose only after the handbrake in a turn, at speed", () => {
    const loose = (kmh: number, input: Partial<CarInput>, spec = redHatchback) =>
      last(drive(at(kmh), [[30, input]], spec)).tyres?.loose;
    expect(loose(90, { steer: 0.3, handbrake: true })).toBe(1);
    expect(loose(90, { steer: 1, throttle: 1 })).toBeUndefined();
    expect(loose(90, { handbrake: true })).toBeUndefined();
    expect(loose(90, { steer: 1, handbrake: true, brake: true })).toBeUndefined();
    expect(loose(15, { steer: 1, handbrake: true })).toBeUndefined();
    expect(loose(0, { steer: 1, handbrake: true })).toBeUndefined();
    expect(loose(50, { steer: 1, handbrake: true }, tank)).toBeUndefined();
    // Nor does the tail of a car without a drift of its own, on the same wheels.
    const steady = { ...redHatchback, drift: undefined };
    expect(loose(90, { steer: 0.3, handbrake: true }, steady)).toBeUndefined();
  });

  test("the handbrake held with full steering ends in a spin", () => {
    const states = drive(at(90), [[180, { steer: 1, handbrake: true }]]);
    expect(last(states).heading / DEG).toBeGreaterThan(110);
    const backwards = states.find(({ speed }) => speed < -5) as CarState;
    // Gas and opposite steering do not save a car that slides backwards.
    expect(last(drive(backwards, [[20, hold]])).speed).toBeLessThan(0);
  });
});

describe("gas and opposite steering hold the slide", () => {
  test("for 4 s between 15 and 45 degrees, and not slower than 45 km/h", () => {
    const start = last(drive(at(90), swing));
    const held = drive(start, [[240, hold]]).slice(30);
    expect(Math.min(...held.map(slip))).toBeGreaterThan(15);
    expect(Math.max(...held.map(slip))).toBeLessThan(45);
    expect(last(held).speed * 3.6).toBeGreaterThan(45);
    expect(last(held).speed * 3.6).toBeLessThan(90);
    // It is a bend, not a straight slide: the car goes on turning to the left.
    expect(last(held).heading - (held[0] as CarState).heading).toBeGreaterThan(30 * DEG);
    expect(last(held).tyres?.loose).toBe(1);
    // The front wheels show the opposite steering.
    expect(last(held).tyres?.roadSteer).toBeLessThan(-10 * DEG);
  });

  test("the keys of a player: A, then Space, then W and D", () => {
    let car = at(90);
    const angles: number[] = [];
    const press = (ticks: number, ...keys: string[]) => {
      for (let tick = 0; tick < ticks; tick++) {
        car = stepCar(car, carInput(holding(...keys), car.speed));
        angles.push(slip(car));
      }
    };
    press(15, "KeyW", "KeyA");
    press(50, "KeyA", "Space");
    press(240, "KeyW", "KeyD");
    const held = angles.slice(-180);
    expect(Math.min(...held)).toBeGreaterThan(15);
    expect(Math.max(...held)).toBeLessThan(45);
  });

  test("less opposite steering slides deeper, and right mirrors left", () => {
    const deep = last(drive(at(90), [...swing, [120, { throttle: 1, steer: -0.3 }]]));
    const shallow = last(drive(at(90), [...swing, [120, hold]]));
    expect(slip(deep)).toBeGreaterThan(slip(shallow) + 5);
    const mirrored = [...swing, [120, hold] as const].map(([ticks, input]): Part => [
      ticks,
      { ...input, steer: 0 - (input.steer ?? 0) },
    ]);
    const right = last(drive(at(90), mirrored));
    expect(right.x).toBe(-shallow.x);
    expect(right.z).toBe(shallow.z);
  });

  test("the slide ends when the car gets slow", () => {
    const states = drive(at(35), [...swing, [60, hold]]);
    const slow = states.filter(({ speed }) => speed * 3.6 < 20);
    expect(slow.length).toBeGreaterThan(0);
    expect(slow.at(-1)?.tyres?.loose ?? 0).toBeLessThan(1);
  });
});

describe("letting go ends the slide", () => {
  test.each([
    ["gas and straight wheels", { throttle: 1 }],
    ["opposite steering without gas", { steer: -1 }],
    ["gas and steering into the bend", { throttle: 1, steer: 0.3 }],
  ])("%s: the tyres grip again within 2 s, without a jerk", (_, input) => {
    const states = drive(last(drive(at(90), swing)), [[120, input]]);
    expect(states.slice(-20).every((car) => Math.abs(slip(car)) < 8)).toBe(true);
    expect(last(states).tyres).not.toHaveProperty("loose");
    const rates = states.map(({ tyres }) => tyres?.yawRate ?? 0);
    const jerks = rates.slice(2).map((rate, i) => Math.abs(rate - (rates[i + 1] as number)));
    expect(Math.max(...jerks)).toBeLessThan(0.25);
  });
});

describe("each vehicle drifts in its own way", () => {
  const held = (spec: VehicleSpec, surface: RoadSurface) =>
    slip(last(drive(at(90), [...swing, [150, hold]], spec, surface)));

  test("the buggy slides more on grass than on asphalt, and less there than the red car", () => {
    expect(held(buggy, "other")).toBeGreaterThan(held(buggy, "carriageway") + 5);
    expect(held(buggy, "carriageway")).toBeLessThan(held(redHatchback, "carriageway"));
    expect(held(buggy, "carriageway")).toBeGreaterThan(8);
  });

  test("the tank turns on its tracks and never slides", () => {
    expect(held(tank, "carriageway")).toBe(0);
  });
});

describe("the wheels after a drift (A-34, A-65)", () => {
  const grid = createCarCollisionGrid([]);
  /** The number of bent wheels after a drive in the session. */
  const bent = (parts: readonly Part[]) => {
    const spawn = { x: 0, z: 0, heading: 0 };
    let session = { ...newCarSession(spawn), car: at(180) };
    for (const [ticks, input] of parts)
      for (let tick = 0; tick < ticks; tick++)
        session = stepCarSession(session, { ...idle, ...input }, grid, { spawn }).session;
    return Object.values(session.damage.wear?.wheels ?? {}).filter((wear) => wear > 0).length;
  };

  test("a drift that the player holds bends no wheel, a long slide still does", () => {
    expect(bent([...swing, [200, { throttle: 1, steer: -0.3 }]])).toBe(0);
    // The same angles on the handbrake: the player holds nothing, so the wheel pays for it.
    expect(bent([[260, { steer: 0.3, handbrake: true }]])).toBe(1);
  });
});
