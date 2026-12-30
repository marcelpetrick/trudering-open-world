// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-042, A-54: how the car handles, measured against a real compact car. The limits are the pass
// limits of the table in docs/tech.md B9: change both together.
import { describe, expect, test } from "vitest";
import { collideCar, createCarCollisionGrid } from "../../../src/car/collision";
import {
  CAR_STEP_SECONDS,
  stepCar,
  surfaceGrip,
  surfaceTraction,
  type CarInput,
  type CarState,
} from "../../../src/car/physics";
import { kerbContact } from "../../../src/car/roadDamage";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { redHatchback, type VehicleSpec } from "../../../src/car/spec";
import { driftAngle } from "../../../src/car/wheelDamage";
import { carInput } from "../../../src/game/input";
import { holding } from "../game/players";

const DEG = Math.PI / 180;
const G = 9.81;
const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const straightTyres = {
  yawRate: 0,
  lateralAccel: 0,
  slipAngle: 0,
  frontSlip: 0,
  rearSlip: 0,
  rearLocked: false,
  roadSteer: 0,
};

interface Ground {
  readonly traction?: number;
  readonly grip?: number;
  readonly spec?: VehicleSpec;
}

const at = (kmh: number, slipDegrees = 0): CarState => ({
  x: 0,
  z: 0,
  heading: 0,
  speed: kmh / 3.6,
  steerAngle: 0,
  tyres: { ...straightTyres, slipAngle: slipDegrees * DEG },
});
const slip = (car: CarState) => Math.abs(car.tyres?.slipAngle ?? 0) / DEG;

/** Every state of a drive; the input may depend on the state, as a driver's does. */
function drive(
  start: CarState,
  ticks: number,
  input: CarInput | ((car: CarState, tick: number) => CarInput),
  { traction = 1, grip = 1, spec = redHatchback }: Ground = {},
): CarState[] {
  const states = [start];
  let car = start;
  for (let tick = 0; tick < ticks; tick++) {
    const now = typeof input === "function" ? input(car, tick) : input;
    car = stepCar(car, now, spec, traction, 0, grip);
    states.push(car);
  }
  return states;
}

const last = (states: readonly CarState[]) => states.at(-1) as CarState;
/** Turn rate in degrees per second between each two states. */
const turnRates = (states: readonly CarState[]) =>
  states.slice(1).map((car, i) => (car.heading - (states[i] as CarState).heading) / DEG / (1 / 60));
/** The keys a player holds, read as the game reads them. */
const keys =
  (...pressed: string[]) =>
  (car: CarState) =>
    carInput(holding(...pressed), car.speed);
const grass = { traction: surfaceTraction("other"), grip: surfaceGrip("other") };

describe("cornering", () => {
  test.each([
    [30, 7, 10],
    [50, 20, 26],
    [100, 80, 105],
  ])("full lock at %i km/h drives a circle of %i to %i m", (kmh, least, most) => {
    const cruise = (car: CarState): CarInput => ({
      ...idle,
      steer: 1,
      throttle: Math.min(1, Math.max(0, (kmh / 3.6 - car.speed) * 1.5 + 0.15)),
    });
    const states = drive(at(kmh), 360, cruise);
    const rates = turnRates(states).slice(-120);
    // The turn is steady: it neither swings nor fades.
    expect(Math.max(...rates) - Math.min(...rates)).toBeLessThan(1.5);
    const radius = last(states).speed / ((rates.at(-1) ?? NaN) * DEG);
    expect(radius).toBeGreaterThan(least);
    expect(radius).toBeLessThan(most);
    const side = last(states).speed ** 2 / radius / G;
    expect(side).toBeGreaterThan(0.78);
    expect(side).toBeLessThan(0.92);
    // Nine tenths of the turn come within 0.45 s.
    const all = turnRates(states);
    const quick = all.findIndex((rate) => rate >= 0.9 * (all.at(-1) ?? NaN)) + 1;
    expect(quick / 60).toBeLessThanOrEqual(0.45);
  });

  test.each([
    [30, 9],
    [50, 8],
    [100, 8],
    [180, 8],
  ])(
    "a short tap at %i km/h turns the car by less than %i degrees, then it runs straight",
    (kmh, most) => {
      const tap = drive(at(kmh), 18, { ...idle, steer: 1, throttle: 0.2 });
      const after = drive(last(tap), 60, { ...idle, throttle: 0.2 });
      const turned = (last(after).heading - last(tap).heading) / DEG;
      expect(turned).toBeGreaterThan(0);
      expect(turned).toBeLessThan(most);
      expect(Math.abs(turnRates(after).at(-1) ?? NaN)).toBeLessThan(0.6);
    },
  );

  test("the turn goes on without a jerk when the tyre model takes over from rolling", () => {
    for (const steer of [1, 0.5, -1]) {
      const states = drive(at(3), 200, { ...idle, steer, throttle: 0.6 });
      const rates = turnRates(states).slice(30);
      const steps = rates.slice(1).map((rate, i) => Math.abs(rate - (rates[i] as number)));
      expect(last(states).speed * 3.6).toBeGreaterThan(20);
      expect(Math.max(...steps)).toBeLessThan(1);
    }
  });

  test("the rear axle is the stiffer one, and the front lets go first", () => {
    expect(redHatchback.rearPeakSlip).toBeLessThan(redHatchback.frontPeakSlip);
    expect(redHatchback.frontGrip).toBeLessThan(1);
    const { tyres } = last(drive(at(80), 120, { ...idle, steer: 1, throttle: 0.4 }));
    expect((tyres?.frontSlip ?? 0) / redHatchback.frontPeakSlip).toBeGreaterThan(
      (tyres?.rearSlip ?? 1) / redHatchback.rearPeakSlip,
    );
  });

  test("steering left and right gives mirrored paths", () => {
    const left = last(drive(at(70), 90, { ...idle, steer: 1, throttle: 1 }));
    const right = last(drive(at(70), 90, { ...idle, steer: -1, throttle: 1 }));
    expect(right.x).toBe(-left.x);
    expect(right.z).toBe(left.z);
    expect(right.heading).toBe(-left.heading);
  });
});

describe("a keyboard driver keeps the car on the road", () => {
  test.each([
    ["asphalt", {}],
    ["grass", grass],
  ])("W and A held from 50 km/h on %s: no spin, and straight again after A", (_, ground) => {
    const bend = drive(at(50), 480, keys("KeyW", "KeyA"), ground);
    expect(Math.max(...bend.map(slip))).toBeLessThan(5);
    expect(Math.min(...turnRates(bend))).toBeGreaterThanOrEqual(0);
    expect(last(bend).speed).toBeGreaterThan(50 / 3.6);
    const straight = drive(last(bend), 60, keys("KeyW"), ground);
    expect(Math.abs(turnRates(straight).at(-1) ?? NaN)).toBeLessThan(0.5);
  });

  test.each([50, 80, 120])(
    "A and D in turn at full throttle from %i km/h never throw the car round",
    (kmh) => {
      const swerve = (car: CarState, tick: number) =>
        keys("KeyW", Math.floor(tick / 40) % 2 ? "KeyD" : "KeyA")(car);
      expect(Math.max(...drive(at(kmh), 360, swerve).map(slip))).toBeLessThan(5);
    },
  );

  test("lifting off the gas in a bend tightens it a little without a slide", () => {
    const bend = drive(at(80), 60, keys("KeyW", "KeyA"));
    const lifted = drive(last(bend), 90, keys("KeyA"));
    expect(Math.max(...lifted.map(slip))).toBeLessThan(5);
    expect(turnRates(lifted).at(-1)).toBeGreaterThan(turnRates(bend).at(-1) ?? NaN);
  });
});

describe("one grip budget for driving, braking and steering", () => {
  test("S and A from 80 km/h still turn the car, but less than A alone", () => {
    const braked = drive(at(80), 60, keys("KeyS", "KeyA"));
    const free = drive(at(80), 60, keys("KeyA"));
    expect(last(braked).heading).toBeGreaterThan(10 * DEG);
    expect(Math.max(...braked.map(slip))).toBeLessThan(5);
    const side = (states: CarState[]) =>
      Math.max(...states.map(({ tyres }) => Math.abs(tyres?.lateralAccel ?? 0)));
    expect(side(braked)).toBeLessThan(0.65 * side(free));
    const total = braked.slice(1).map((car, i) => {
      const slowing = ((braked[i] as CarState).speed - car.speed) / CAR_STEP_SECONDS;
      return Math.hypot(slowing, car.tyres?.lateralAccel ?? 0) / G;
    });
    expect(Math.max(...total)).toBeLessThan(1.2);
  });

  test("full throttle in first gear takes side grip and drive force from a turning car", () => {
    const pulling = drive(at(35), 40, { ...idle, steer: 1, throttle: 1 });
    const rolling = drive(at(35), 40, { ...idle, steer: 1 });
    expect(last(pulling).heading).toBeLessThan(last(rolling).heading);
    const ahead = drive(at(35), 40, { ...idle, throttle: 1 });
    expect(last(pulling).speed).toBeLessThan(last(ahead).speed);
    // Traction control keeps the tyres steering: three quarters of the side grip stay.
    expect(last(pulling).tyres?.lateralAccel).toBeGreaterThan(0.6 * redHatchback.gripLimit);
  });

  test("braking moves the load to the front axle, the gas to the rear, and rest evens it out", () => {
    const load = (states: CarState[]) => last(states).tyres?.loadShift ?? NaN;
    const { brakeDecel, massHeight, wheelBase } = redHatchback;
    const braking = drive(at(100), 90, { ...idle, brake: true });
    expect(load(braking)).toBeCloseTo((brakeDecel * massHeight) / (wheelBase * G), 3);
    expect(load(drive(at(30), 60, { ...idle, throttle: 1 }))).toBeLessThan(-0.05);
    expect(load(drive(at(10), 60, { ...idle, brake: true }))).toBe(0);
    // A very high vehicle cannot lift an axle off the road.
    const tall = { ...redHatchback, massHeight: 5 };
    expect(load(drive(at(100), 60, { ...idle, brake: true }, { spec: tall }))).toBe(0.25);
  });
});

describe("slides", () => {
  test("a car that slides sideways loses speed, on the gas too", () => {
    for (const throttle of [0, 1]) {
      const states = drive(at(60, 60), 240, { ...idle, throttle });
      const sliding = states.filter((car) => slip(car) > 20);
      expect(sliding.length).toBeGreaterThan(30);
      const fastest = Math.max(...sliding.map(({ speed }) => speed));
      expect(fastest * 3.6).toBeLessThan(60.5);
    }
    expect(last(drive(at(60, 60), 60, idle)).speed * 3.6).toBeLessThan(45);
  });

  test("a 30 degree slide ends by itself: the front wheels follow the path", () => {
    const states = drive(at(60, 30), 150, idle);
    expect(slip(last(states))).toBeLessThan(1);
    expect(last(states).speed * 3.6).toBeGreaterThan(30);
    expect(states[10]?.tyres?.roadSteer).toBeLessThan(-15 * DEG);
    // Under slideFree the wheels stay where the player holds them.
    expect(stepCar(at(60, 4), idle).tyres?.roadSteer).toBeCloseTo(0, 12);
  });

  test("the front wheels swing over quickly in a slide, but never in one tick", () => {
    const turn = drive(at(60), 40, keys("KeyA", "Space"));
    const states = [last(turn), ...drive(last(turn), 60, idle).slice(1)];
    const angles = states.map(({ tyres }) => tyres?.roadSteer ?? NaN);
    const most = 2 * redHatchback.steerSpeed * CAR_STEP_SECONDS;
    angles.slice(1).forEach((angle, i) => {
      expect(Math.abs(angle - (angles[i] as number))).toBeLessThanOrEqual(most + 1e-12);
    });
    expect(Math.min(...angles)).toBeLessThan(-15 * DEG);
  });

  test("a handbrake turn swings the tail out, and the car catches itself after Space", () => {
    const turn = drive(at(60), 40, keys("KeyA", "Space"));
    expect(slip(last(turn))).toBeGreaterThan(20);
    expect(last(turn).heading).toBeGreaterThan(25 * DEG);
    const caught = drive(last(turn), 120, keys("KeyW"));
    expect(slip(last(caught))).toBeLessThan(2);
    expect(Math.abs(turnRates(caught).at(-1) ?? NaN)).toBeLessThan(3);
    expect(last(caught).speed * 3.6).toBeGreaterThan(35);
  });

  test("steering against a slide of 26 degrees catches it within 2 s", () => {
    const slide = last(drive(at(60), 40, keys("KeyA", "Space")));
    expect(slip(slide)).toBeGreaterThan(25);
    const caught = drive(slide, 120, keys("KeyD"));
    const end = caught.findIndex((car) => slip(car) < 10 && (car.tyres?.yawRate ?? 1) < 0);
    expect(end).toBeGreaterThan(0);
  });

  test("a spin turns past 90 degrees, slides on backwards and only ever loses speed", () => {
    const states = drive(at(60), 150, { ...idle, steer: 1, handbrake: true });
    states.slice(1).forEach((car, i) => {
      const before = states[i] as CarState;
      expect(Math.abs(car.speed)).toBeLessThanOrEqual(Math.abs(before.speed) + 1e-9);
      // The path stays smooth although the sign of the speed and of the slip angle change.
      const moved = Math.hypot(car.x - before.x, car.z - before.z) / CAR_STEP_SECONDS;
      expect(moved).toBeLessThanOrEqual(Math.abs(before.speed) + 1e-9);
      expect(moved).toBeGreaterThan(Math.abs(before.speed) - 0.4);
    });
    const backwards = states.filter(({ speed }) => speed < -redHatchback.reverseMaxSpeed);
    expect(backwards.length).toBeGreaterThan(10);
    expect(last(states).heading).toBeGreaterThan(110 * DEG);
    // Damage counts one slide all the way round (A-34), so its sign never changes.
    const drifting = states.filter((car) => slip(car) > 25 && Math.abs(car.speed) > 5);
    expect(drifting.every((car) => driftAngle(car) > 0)).toBe(true);
  });

  test.each([
    [80, 1],
    [80, 0.5],
    [40, 1],
  ])(
    "S stops a car that slides sideways at %i km/h (grip %d) sooner than letting go",
    (kmh, grip) => {
      /** Seconds and metres until the car stands, or almost. */
      const stop = (degrees: number, input: CarInput) => {
        const states = drive(at(kmh, degrees), 60 * 30, input, { grip });
        const end = states.findIndex((car) => Math.abs(car.speed) < 0.5);
        expect(end).toBeGreaterThan(0);
        const { x, z } = states[end] as CarState;
        return { seconds: end / 60, metres: Math.hypot(x, z) };
      };
      const straight = stop(0, { ...idle, brake: true });
      for (const degrees of [20, 45, 60, 80, 90, 120]) {
        for (const steer of [0, 1, -1]) {
          const braked = stop(degrees, { ...idle, steer, brake: true });
          // The braked tyres work against the whole slide, about as well as straight on.
          expect(braked.seconds, `${degrees}°, steer ${steer}`).toBeLessThan(
            1.35 * straight.seconds,
          );
          expect(braked.metres, `${degrees}°, steer ${steer}`).toBeLessThan(1.35 * straight.metres);
        }
        const free = stop(degrees, idle);
        expect(stop(degrees, { ...idle, brake: true }).seconds).toBeLessThan(free.seconds);
      }
    },
  );

  test("a slow sideways slide fades out; it does not snap straight", () => {
    const sliding = drive(at(6, 80), 1, idle);
    expect(slip(last(sliding))).toBeGreaterThan(40);
    expect(last(drive(at(6, 80), 120, { ...idle, brake: true })).speed).toBe(0);
  });
});

describe("engine and gears", () => {
  test("full throttle shifts down when the engine turns too slowly to pull", () => {
    const cruising: CarState = {
      ...at(70),
      drive: { gear: 6, gearTime: 1, shiftTime: 0, rpm: 2000, braking: false },
    };
    const lowest = (throttle: number) =>
      Math.min(...drive(cruising, 240, { ...idle, throttle }).map(({ drive }) => drive?.gear ?? 9));
    expect(lowest(1)).toBe(3);
    expect(lowest(0.3)).toBe(4);
    // Never so low that it has to shift up again at once.
    const { kickdownRpm, upshiftFullRpm, gearRatios } = redHatchback;
    gearRatios.slice(1).forEach((ratio, i) => {
      expect((kickdownRpm * (gearRatios[i] as number)) / ratio).toBeLessThan(upshiftFullRpm);
    });
  });

  test("lifting off in town slows the car from 50 to 30 km/h in 8 to 14 s", () => {
    const third = { gear: 4, gearTime: 1, shiftTime: 0, rpm: 2000, braking: false };
    const states = drive({ ...at(50), drive: third }, 60 * 20, idle);
    const seconds = states.findIndex(({ speed }) => speed < 30 / 3.6) / 60;
    expect(seconds).toBeGreaterThan(8);
    expect(seconds).toBeLessThan(14);
  });

  test("the brake stops the car from 50 km/h in about 10 m and from 100 km/h in about 40 m", () => {
    const distance = (kmh: number) => last(drive(at(kmh), 60 * 5, { ...idle, brake: true })).z;
    expect(distance(50)).toBeCloseTo(9.9, 1);
    expect(distance(100)).toBeCloseTo(39.8, 1);
  });
});

describe("the step", () => {
  test("no input makes a number that is not finite", () => {
    const values = [NaN, Infinity, -Infinity, 1e300, -1, 0, 0.4, 1];
    const starts = [at(0), at(8), at(-10), at(60, 45), at(200), at(-60, -80), at(5, 90)];
    for (const start of starts) {
      for (const grip of [1, 0.5, 0]) {
        let car = start;
        for (let tick = 0; tick < 256; tick++) {
          const input = {
            throttle: values[tick % 8] as number,
            steer: values[(tick >> 3) % 8] as number,
            brake: tick % 5 === 0,
            handbrake: tick % 7 === 0,
          };
          car = stepCar(car, input, redHatchback, grip, 0, grip);
          const { tyres, drive } = car;
          for (const value of Object.values({ ...car, ...tyres, ...drive })) {
            if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
          }
        }
      }
    }
    expect(stepCar(at(20), { ...idle, throttle: NaN, steer: NaN })).toEqual(stepCar(at(20), idle));
  });

  test("the same input gives the same drive, and the state before stays as it was", () => {
    const input = (_: CarState, tick: number): CarInput => ({
      throttle: Math.sin(tick / 9),
      steer: Math.sin(tick / 31),
      brake: tick % 90 > 80,
      handbrake: tick % 200 > 170,
    });
    const first = drive(at(40), 600, input);
    // Another car in between must leave no trace: the step keeps nothing from its last call.
    const second = drive(at(40), 600, (car, tick) => {
      stepCar(at(120, 50), { ...idle, handbrake: true, steer: -1 });
      return input(car, tick);
    });
    expect(second).toEqual(first);
    const frozen = Object.freeze({ ...at(50), tyres: Object.freeze(straightTyres) });
    const next = stepCar(frozen, { ...idle, steer: 1, throttle: 1 });
    expect(next).not.toBe(frozen);
    expect(next.tyres).not.toBe(frozen.tyres);
  });
});

describe("another vehicle needs only another spec", () => {
  const other: VehicleSpec = {
    ...redHatchback,
    length: 3,
    width: 1.4,
    track: 1.2,
    wheelBase: 2,
    rearAxleOffset: 1,
    frontDriveShare: 0.5,
    ground: {
      carriageway: { drive: 1, grip: 0.9 },
      sidewalk: { drive: 0.9, grip: 0.8 },
      other: { drive: 0.8, grip: 0.7 },
    },
  };

  test("the ground table of the spec sets the drive force and the grip", () => {
    for (const surface of ["carriageway", "sidewalk", "other"] as const) {
      expect(surfaceTraction(surface, other)).toBe(other.ground[surface].drive);
      expect(surfaceGrip(surface, other)).toBe(other.ground[surface].grip);
    }
    expect(surfaceGrip("carriageway")).toBe(1);
    expect(surfaceGrip("sidewalk")).toBe(0.5);
    expect(surfaceGrip("other")).toBe(0.5);
  });

  test("the session drives the vehicle it is given", () => {
    const open = createCarCollisionGrid([]);
    const spawn = { x: 0, z: 0, heading: 0 };
    const session = newCarSession(spawn);
    const input = { ...idle, throttle: 1, steer: 1 };
    const step = (spec?: VehicleSpec) =>
      stepCarSession(session, input, open, {
        spawn,
        surfaceAt: () => "other",
        ...(spec && { spec }),
      }).session.car;
    expect(step(other)).toEqual(stepCar(session.car, input, other, 0.8, 0, 0.7));
    expect(step()).toEqual(stepCar(session.car, input, redHatchback, 0.5, 0, 0.5));
    expect(step(other).speed).toBeGreaterThan(step().speed);
  });

  test("the box and the wheels have the size of the vehicle", () => {
    // A trunk 0.8 m to the side: beside the narrow vehicle, in the way of the hatchback.
    const grid = createCarCollisionGrid([], [{ x: 0.95, z: 3, radius: 0.1 }]);
    const before = at(36);
    const after = { ...before, z: 3 };
    expect(collideCar(grid, before, after, undefined, 0, other).contact).toBeUndefined();
    expect(collideCar(grid, before, after).contact?.kind).toBe("tree");
    // The next call without a spec has the hatchback's box again.
    expect(collideCar(grid, before, after, undefined, 0, other).contact).toBeUndefined();

    const road = {
      surfaceAt: (x: number) => (x < 0.7 ? "carriageway" : "sidewalk"),
      groundAt: (x: number) => (x < 0.7 ? 0 : 0.12),
    };
    const roll = { ...at(36), z: 0.1 };
    expect(kerbContact(at(36), roll, road, { track: 1, wheelBase: 2 })).toBeUndefined();
    expect(kerbContact(at(36), roll, road, { track: 1.4, wheelBase: 2 })?.point).toEqual([
      0.7, -0.9,
    ]);
  });

  test.each([0, 0.5, 1])(
    "a drive share of %d at the front axle stays stable at full throttle",
    (share) => {
      const spec = { ...redHatchback, frontDriveShare: share };
      for (const ground of [{}, grass]) {
        const states = drive(at(30), 360, keys("KeyW", "KeyA"), { ...ground, spec });
        expect(Math.max(...states.map(slip))).toBeLessThan(8);
        expect(last(states).speed * 3.6).toBeGreaterThan(35);
      }
    },
  );
});
