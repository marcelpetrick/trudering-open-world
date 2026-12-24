// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, test } from "vitest";
import {
  CAR_STEP_SECONDS,
  carTelemetry,
  engineTorque,
  gearLabel,
  stepCar,
  surfaceTraction,
  type CarInput,
  type CarState,
} from "../../../src/car/physics";
import { redHatchback } from "../../../src/car/spec";

const parked: CarState = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const KMH = 1 / 3.6;

function run(start: CarState, input: CarInput, frames: number, spec = redHatchback): CarState {
  let car = start;
  for (let frame = 0; frame < frames; frame++) car = stepCar(car, input, spec);
  return car;
}

/** Position of the rear axle: the footprint centre moved back along the heading. */
function rearAxle(car: CarState) {
  const back = redHatchback.rearAxleOffset;
  return { x: car.x - back * Math.sin(car.heading), z: car.z - back * Math.cos(car.heading) };
}

test("full throttle reaches 200 km/h and the service brake stops the car", () => {
  expect(redHatchback.maxSpeed).toBe(200 / 3.6);
  let car = run(parked, { ...idle, throttle: 1 }, 60 * 45);
  expect(car.speed).toBe(redHatchback.maxSpeed);
  const { z } = car;
  const braking = stepCar(car, { ...idle, brake: true });
  expect(car.speed - braking.speed).toBeCloseTo(redHatchback.brakeDecel * CAR_STEP_SECONDS, 12);
  car = run(car, { ...idle, brake: true }, 60 * 9);
  expect(car.speed).toBe(0);
  expect(car.z).toBeGreaterThan(z);
});

describe("engine torque curve", () => {
  const { torqueCurve } = redHatchback;
  test("hits each point of the curve and is linear in between", () => {
    for (const [rpm, torque] of torqueCurve) expect(engineTorque(rpm, torqueCurve)).toBe(torque);
    expect(engineTorque(1500, torqueCurve)).toBe(112.5);
    expect(engineTorque(4500, torqueCurve)).toBe(206.5);
  });

  test("stays flat below the first and above the last point, and is zero without a curve", () => {
    expect(engineTorque(0, torqueCurve)).toBe(95);
    expect(engineTorque(9000, torqueCurve)).toBe(210);
    expect(engineTorque(3000, [])).toBe(0);
  });
});

test("uses a direct ratio while a retained gear is missing from the current specification", () => {
  const state = {
    ...parked,
    speed: 20,
    drive: { gear: 6, gearTime: 0, shiftTime: 0, rpm: 900, braking: false },
  };
  const throttle = { ...idle, throttle: 1 };
  const missingGear = stepCar(state, throttle, { ...redHatchback, gearRatios: [3] });
  const directGear = stepCar(state, throttle, {
    ...redHatchback,
    gearRatios: [3, 2, 1.5, 1.2, 1, 1],
  });
  expect(missingGear).toEqual(directGear);
  expect(missingGear.drive?.gear).toBe(6);
  expect(missingGear.drive?.rpm).toBeCloseTo((20 * 3.9 * 60) / (0.32 * 2 * Math.PI), 10);
});

/** Seconds of full throttle from rest until the speed first reaches the target. */
function secondsTo(target: number): number {
  let car = parked;
  let frames = 0;
  while (car.speed < target && frames < 60 * 60) {
    car = stepCar(car, { ...idle, throttle: 1 });
    frames++;
  }
  return frames * CAR_STEP_SECONDS;
}

describe("acceleration feel", () => {
  // REQ-006 (owner 2026-12-15): real acceleration and a top speed of 200 km/h. With 0 to
  // 100 km/h in about 8 s, a real hatchback reaches 50 km/h in 3 to 4 s.
  test("0 to 50 km/h takes 3 to 4 s", () => {
    const seconds = secondsTo(50 * KMH);
    expect(seconds).toBeGreaterThanOrEqual(3);
    expect(seconds).toBeLessThanOrEqual(4);
  });

  test("0 to 100 km/h takes 8 s within five percent", () => {
    const seconds = secondsTo(100 * KMH);
    expect(seconds).toBeGreaterThanOrEqual(7.6);
    expect(seconds).toBeLessThanOrEqual(8.4);
  });

  test("0 to 200 km/h takes about 30 s (28 to 32 s)", () => {
    const seconds = secondsTo(200 * KMH);
    expect(seconds).toBeGreaterThanOrEqual(28);
    expect(seconds).toBeLessThanOrEqual(32);
  });

  test("the speed rises at every tick that has drive force and ends at the limit", () => {
    let car = parked;
    const speeds = [car.speed];
    for (let frame = 0; frame < 60 * 40; frame++) {
      const next = stepCar(car, { ...idle, throttle: 1 });
      const shifting = (car.drive?.shiftTime ?? 0) > 0 || (next.drive?.shiftTime ?? 0) > 0;
      if (!shifting) expect(next.speed).toBeGreaterThanOrEqual(car.speed);
      car = next;
      speeds.push(car.speed);
    }
    expect(speeds[60]).toBeGreaterThan(3);
    expect(speeds[60]).toBeLessThan(6);
    expect(speeds.at(-1)).toBe(redHatchback.maxSpeed);
  });

  test("an automatic gearbox shifts up through six gears in order and never down", () => {
    expect(redHatchback.gearRatios).toHaveLength(6);
    let car = parked;
    const gears: number[] = [];
    for (let frame = 0; frame < 60 * 40; frame++) {
      car = stepCar(car, { ...idle, throttle: 1 });
      gears.push(car.drive?.gear ?? NaN);
    }
    expect(gears[0]).toBe(1);
    expect([...new Set(gears)]).toEqual([1, 2, 3, 4, 5, 6]);
    for (let gear = 1; gear < 6; gear++) {
      expect(gears.lastIndexOf(gear)).toBe(gears.indexOf(gear + 1) - 1);
    }
    expect(gearLabel(car)).toBe("6");
  });

  test("the engine speed stays between idle and the redline", () => {
    let car = parked;
    for (let frame = 0; frame < 60 * 40; frame++) {
      car = stepCar(car, { ...idle, throttle: 1 });
      expect(car.drive?.rpm).toBeGreaterThanOrEqual(redHatchback.idleRpm);
      expect(car.drive?.rpm).toBeLessThanOrEqual(redHatchback.redlineRpm);
    }
  });

  test("beyond the redline in a held gear the engine speed is capped and the drive is cut", () => {
    // 20 m/s in first gear turns the wheels at 6983 rpm; the gear is too new to shift up.
    const drive = { gear: 1, gearTime: 0, shiftTime: 0, rpm: 6800, braking: false };
    const revving: CarState = { ...parked, speed: 20, drive };
    const next = stepCar(revving, { ...idle, throttle: 1 });
    expect(next.drive?.gear).toBe(1);
    expect(next.drive?.rpm).toBe(redHatchback.redlineRpm);
    // Only drag and rolling resistance act: 320.13 N on 1250 kg for one tick.
    const resistance = 0.5 * 1.225 * redHatchback.dragArea * 20 ** 2 + 0.013 * 1250 * 9.81;
    expect(next.speed).toBeCloseTo(20 - resistance / 1250 / 60, 12);
  });

  test("there is no drive force while the gears change", () => {
    let car = parked;
    let paused = 0;
    for (let frame = 0; frame < 60 * 9; frame++) {
      const next = stepCar(car, { ...idle, throttle: 1 });
      if (next.drive && next.drive.shiftTime > 0 && next.drive.shiftTime < 0.2) {
        paused++;
        expect(next.speed).toBeLessThan(car.speed);
      }
      car = next;
    }
    expect(paused).toBeGreaterThan(5);
  });

  test("lifting off brakes with the engine, more than rolling resistance alone", () => {
    const cruising = run(parked, { ...idle, throttle: 1 }, 60 * 9);
    const coast = run(cruising, idle, 60);
    const rolling = redHatchback.rollingCoeff * 9.81;
    expect(cruising.speed - coast.speed).toBeGreaterThan(2 * rolling);
    expect(cruising.speed - coast.speed).toBeLessThan(1.5);
    expect(coast.speed).toBeGreaterThan(0);
    // The same coast without engine braking loses about 0.43 m/s, the engine adds about 0.92.
    const free = run(cruising, idle, 60, { ...redHatchback, engineBrakeTorquePerRpm: 0 });
    expect(free.speed - coast.speed).toBeGreaterThan(0.85);
    expect(free.speed - coast.speed).toBeLessThan(1);
  });

  test("lifting off and pulsing the throttle does not hunt between gears", () => {
    const cruising = run(parked, { ...idle, throttle: 1 }, 60 * 9);
    let car = cruising;
    let shifts = 0;
    for (let frame = 0; frame < 60 * 5; frame++) {
      const next = stepCar(car, { ...idle, throttle: Math.floor(frame / 60) % 2 });
      if (next.drive?.gear !== car.drive?.gear) shifts++;
      car = next;
    }
    expect(shifts).toBeLessThanOrEqual(1);
  });

  test("braking downshifts one gear at a time while moving and ends in first gear at rest", () => {
    let car = run(parked, { ...idle, throttle: 1 }, 60 * 9);
    expect(car.drive?.gear).toBe(3);
    const shifts: { gear: number; speed: number }[] = [];
    for (let frame = 0; frame < 60 * 6; frame++) {
      const next = stepCar(car, { ...idle, brake: true });
      if (next.drive?.gear !== car.drive?.gear) {
        shifts.push({ gear: next.drive?.gear ?? NaN, speed: car.speed });
      }
      car = next;
    }
    expect(car.speed).toBe(0);
    expect(car.drive?.gear).toBe(1);
    // Third to second near 8.5 m/s (1500 rpm in third), second to first just before the stop.
    expect(shifts.map(({ gear }) => gear)).toEqual([2, 1]);
    expect(shifts[0]?.speed).toBeGreaterThan(8);
    expect(shifts[1]?.speed).toBeGreaterThan(0.5);
  });

  test("the brake lights are on while the brake slows the car, not at rest or with the handbrake", () => {
    const cruising = run(parked, { ...idle, throttle: 1 }, 60 * 9);
    expect(cruising.drive?.braking).toBe(false);
    const slowing = stepCar(cruising, { ...idle, brake: true });
    expect(slowing.drive?.braking).toBe(true);
    expect(slowing.speed).toBeLessThan(cruising.speed);
    expect(stepCar(cruising, { ...idle, handbrake: true }).drive?.braking).toBe(false);
    // The last tick of a stop leaves the car at rest with the lights off, so a parked car is dark.
    const stopped = run(cruising, { ...idle, brake: true }, 60 * 6);
    expect(stopped.speed).toBe(0);
    expect(stopped.drive?.braking).toBe(false);
    expect(stepCar(stopped, { ...idle, brake: true }).drive?.braking).toBe(false);
  });

  test("reverse gear drives backwards up to the reverse limit and is shown as R", () => {
    const slow = run(parked, { ...idle, throttle: -1 }, 60);
    expect(slow.speed).toBeLessThan(0);
    expect(slow.drive?.gear).toBe(-1);
    expect(gearLabel(slow)).toBe("R");
    const fast = run(slow, { ...idle, throttle: -1 }, 60 * 10);
    expect(fast.speed).toBe(-redHatchback.reverseMaxSpeed);
    expect(fast.z).toBeLessThan(0);
    const stopped = run(fast, { ...idle, brake: true }, 60);
    expect(stopped.speed).toBe(0);
    expect(gearLabel(stopped)).toBe("R");
    expect(run(stopped, { ...idle, throttle: 1 }, 5).drive?.gear).toBe(1);
  });

  test("a car without drive state starts in first gear", () => {
    expect(gearLabel(parked)).toBe("1");
    expect(stepCar(parked, { ...idle, throttle: 1 }).drive?.gear).toBe(1);
  });
});

test("low-speed steering turns the rear axle on the bicycle circle without sideways slip", () => {
  const spec = redHatchback;
  const entry = { ...parked, z: spec.rearAxleOffset, speed: 2, steerAngle: spec.maxSteerAngle };
  const rolling = { ...spec, maxSpeed: 2, rollingCoeff: 0, dragArea: 0 };
  let car = entry;
  const radius = spec.wheelBase / Math.tan(spec.maxSteerAngle);
  for (let frame = 0; frame < 90; frame++) {
    const before = rearAxle(car);
    const headingBefore = car.heading;
    car = stepCar(car, { ...idle, steer: 1, brake: false }, rolling);
    const after = rearAxle(car);
    // The rear wheels roll along the heading: no displacement across the mean heading.
    const mean = (headingBefore + car.heading) / 2;
    const across = (after.x - before.x) * Math.cos(mean) - (after.z - before.z) * Math.sin(mean);
    expect(across).toBeCloseTo(0, 9);
  }
  // Rear axle: circle of the turning radius about (radius, 0); centre: radius of the hypotenuse.
  const rear = rearAxle(car);
  expect(Math.hypot(rear.x - radius, rear.z)).toBeCloseTo(radius, 8);
  expect(Math.hypot(car.x - radius, car.z)).toBeCloseTo(Math.hypot(radius, spec.rearAxleOffset), 8);
  expect(car.heading).toBeGreaterThan(0);
});

test("with the wheels straight the car rolls along its heading", () => {
  const car = run({ ...parked, heading: 0.7, speed: 3 }, idle, 30);
  expect(car.heading).toBe(0.7);
  expect(car.x * Math.cos(0.7) - car.z * Math.sin(0.7)).toBeCloseTo(0, 12);
  expect(car.x * Math.sin(0.7) + car.z * Math.cos(0.7)).toBeGreaterThan(1);
});

describe("controls are clamped to their supported ranges", () => {
  test("throttle beyond the pedal range acts as full throttle on the very first tick", () => {
    expect(stepCar(parked, { ...idle, throttle: 7 })).toEqual(
      stepCar(parked, { ...idle, throttle: 1 }),
    );
    expect(stepCar(parked, { ...idle, throttle: -7 })).toEqual(
      stepCar(parked, { ...idle, throttle: -1 }),
    );
    expect(stepCar(parked, { ...idle, throttle: 1 }).speed).toBeGreaterThan(0);
  });

  test("steering beyond the wheel range follows the normal command at every tick", () => {
    const entry = { ...parked, speed: 3 };
    for (const sign of [1, -1]) {
      let wild = entry;
      let normal = entry;
      for (let frame = 0; frame < 90; frame++) {
        wild = stepCar(wild, { ...idle, steer: 9 * sign });
        normal = stepCar(normal, { ...idle, steer: sign });
        expect(wild).toEqual(normal);
      }
      expect(Math.abs(normal.steerAngle)).toBe(redHatchback.maxSteerAngle);
    }
  });

  test("lateral acceleration stays within the grip limit", () => {
    let car: CarState = { ...parked, speed: 3, steerAngle: redHatchback.maxSteerAngle };
    for (let frame = 0; frame < 60; frame++) {
      car = stepCar({ ...car, speed: 12 }, { ...idle, steer: 1 });
      expect(Math.abs(car.tyres?.lateralAccel ?? Infinity)).toBeLessThanOrEqual(
        redHatchback.gripLimit,
      );
    }
    expect(car.tyres?.roadSteer).toBeLessThan(redHatchback.maxSteerAngle);
  });
});

describe("steering", () => {
  test("eases towards the target without overshoot and settles exactly", () => {
    let car = parked;
    const angles: number[] = [];
    for (let frame = 0; frame < 60; frame++) {
      car = stepCar(car, { ...idle, steer: 1 });
      angles.push(car.steerAngle);
    }
    expect(angles[0]).toBe(redHatchback.steerSpeed * CAR_STEP_SECONDS);
    expect(angles[5]).toBeLessThan(redHatchback.maxSteerAngle);
    const steps = angles.slice(1).map((angle, index) => angle - (angles[index] as number));
    expect(steps.every((step) => step >= 0)).toBe(true);
    const moving = steps.filter((step) => step > 0);
    expect(moving.at(-1)).toBeLessThan(moving[0] as number);
    expect(moving.length).toBeGreaterThan(12);
    expect(Math.max(...angles)).toBe(redHatchback.maxSteerAngle);
    expect(angles.at(-1)).toBe(redHatchback.maxSteerAngle);
  });

  test("returns to centre by itself and turns the other way", () => {
    const turned = run(parked, { ...idle, steer: -1 }, 60);
    expect(turned.steerAngle).toBe(-redHatchback.maxSteerAngle);
    expect(run(turned, idle, 60).steerAngle).toBe(0);
    expect(stepCar(turned, { ...idle, steer: 1 }).steerAngle).toBeGreaterThan(turned.steerAngle);
  });

  test("a stationary car turns the wheels but not its heading", () => {
    expect(stepCar(parked, { ...idle, steer: -1 }).heading).toBe(0);
  });
});

test("handbrake overrides propulsion and stops reverse travel without overshoot", () => {
  const reversing = { ...parked, speed: -1 };
  const course = { ...idle, throttle: -1, brake: true, handbrake: true };
  const next = stepCar(reversing, course);
  expect(next.speed).toBe(-1 + redHatchback.handbrakeDecel * CAR_STEP_SECONDS);
  expect(next.z).toBeCloseTo(((-1 + next.speed) * CAR_STEP_SECONDS) / 2, 12);
  const stopped = stepCar({ ...parked, speed: -0.02 }, { ...idle, handbrake: true });
  expect(stopped.speed).toBe(0);
  expect(stopped.z).toBeCloseTo(-(0.02 ** 2) / (2 * redHatchback.handbrakeDecel), 12);
  expect(stepCar(parked, course).speed).toBe(0);
  expect(stepCar(parked, course).z).toBe(0);
});

test("coasting without engine braking loses speed by exactly drag and rolling resistance", () => {
  const spec = { ...redHatchback, engineBrakeTorquePerRpm: 0 };
  const moving = { ...parked, speed: 5 };
  const resistance =
    0.5 * 1.225 * spec.dragArea * moving.speed ** 2 + spec.rollingCoeff * spec.mass * 9.81;
  expect(stepCar(moving, idle, spec).speed).toBeCloseTo(
    moving.speed - (resistance / spec.mass) * CAR_STEP_SECONDS,
    12,
  );
  const reversing = { ...parked, speed: -3.5 };
  const backResistance =
    0.5 * 1.225 * spec.dragArea * reversing.speed ** 2 + spec.rollingCoeff * spec.mass * 9.81;
  expect(stepCar(reversing, idle, spec).speed).toBeCloseTo(
    reversing.speed + (backResistance / spec.mass) * CAR_STEP_SECONDS,
    12,
  );
});

test("at top speed the tyres limit turning force even at full lock", () => {
  const entry = { ...parked, speed: redHatchback.maxSpeed, steerAngle: redHatchback.maxSteerAngle };
  const fast = stepCar(entry, { ...idle, throttle: 1, steer: 1 });
  expect(fast.tyres?.roadSteer).toBeLessThan(redHatchback.maxSteerAngle);
  expect(fast.tyres?.lateralAccel).toBeGreaterThan(0);
  expect(fast.tyres?.lateralAccel).toBeLessThan(redHatchback.gripLimit);
  expect(fast.heading).toBeGreaterThan(0);
});

test("coasting at a crawl stops without crossing zero", () => {
  expect(stepCar({ ...parked, speed: 0.001 }, idle).speed).toBe(0);
  expect(stepCar({ ...parked, speed: -0.001 }, idle).speed).toBe(0);
  expect(run({ ...parked, speed: 1 }, idle, 60 * 30).speed).toBe(0);
});

describe("telemetry for the engine sound", () => {
  const cruising = run(parked, { ...idle, throttle: 1 }, 60 * 9);

  test("reports the engine speed, gear, pedals and speed of the car", () => {
    expect(carTelemetry(cruising, { ...idle, throttle: 0.4 })).toEqual({
      rpm: cruising.drive?.rpm,
      gear: cruising.drive?.gear,
      throttle: 0.4,
      brake: 0,
      speed: cruising.speed,
      slip: 0,
      brakeSlip: 0,
      surface: "carriageway",
    });
    expect(carTelemetry(parked, { ...idle, throttle: -3, brake: true })).toMatchObject({
      rpm: redHatchback.idleRpm,
      gear: 1,
      throttle: -1,
      brake: 1,
    });
    expect(carTelemetry(parked, { ...idle, handbrake: true }).brake).toBe(1);
  });

  test("tells while the car is in the air (REQ-067)", () => {
    const flight = { y: 2, climb: 0, above: 2, top: 2, seconds: 0.5, length: 10 };
    expect(carTelemetry({ ...cruising, flight }, idle)).toEqual({
      ...carTelemetry(cruising, idle),
      airborne: true,
    });
  });

  test("slip follows the simulated tyre motion", () => {
    const fast = { ...parked, speed: 30 };
    expect(carTelemetry(fast, { ...idle, steer: 1 }).slip).toBe(0);
    const sliding = run(fast, { ...idle, steer: 1 }, 16);
    const measured = Math.max(
      Math.abs(sliding.tyres?.frontSlip ?? 0),
      Math.abs(sliding.tyres?.rearSlip ?? 0),
    );
    expect(measured).toBeGreaterThan(0);
    expect(carTelemetry(sliding, idle).slip).toBeCloseTo(Math.min(1, measured / 0.5), 12);
    expect(carTelemetry(parked, { ...idle, steer: 1 }).slip).toBe(0);
  });

  test("a moving locked rear tyre reports full slip, while a stopped car stays silent", () => {
    const input = { ...idle, handbrake: true };
    for (const speed of [3, -3, 50]) {
      const locked = stepCar({ ...parked, speed }, input);
      expect(carTelemetry(locked, input)).toMatchObject({ slip: 1, brakeSlip: 1 });
    }
    const almostStill = stepCar({ ...parked, speed: 0.6 }, input);
    expect(carTelemetry(almostStill, input)).toMatchObject({ slip: 0, brakeSlip: 0 });
    const braking = stepCar({ ...parked, speed: 50 * KMH }, { ...idle, brake: true });
    expect(carTelemetry(braking, { ...idle, brake: true }).brakeSlip).toBeCloseTo(
      1 - Math.sqrt(1 - 9.7 / 10.8),
      12,
    );
  });
});

describe("drive force by ground (REQ-027, A-24)", () => {
  /** Ticks of full throttle from rest until the speed first reaches the target. */
  function ticksTo(target: number, traction: number) {
    let car = parked;
    let ticks = 0;
    while (car.speed < target && ticks < 60 * 60) {
      car = stepCar(car, { ...idle, throttle: 1 }, redHatchback, traction);
      ticks++;
    }
    return { ticks, distance: car.z };
  }

  test("the carriageway gives the full drive force, every other ground half of it", () => {
    expect(surfaceTraction("carriageway")).toBe(1);
    expect(surfaceTraction("sidewalk")).toBe(0.5);
    expect(surfaceTraction("other")).toBe(0.5);
  });

  test("the drive force on one tick is halved off the road, against the same resistance", () => {
    const rolling = { ...parked, speed: 10 };
    const full = stepCar(rolling, { ...idle, throttle: 1 }, redHatchback, 1);
    const half = stepCar(rolling, { ...idle, throttle: 1 }, redHatchback, 0.5);
    const coast = stepCar(rolling, { ...idle, throttle: 0 }, redHatchback, 1);
    // Same gear and engine speed on both grounds: only the drive force differs.
    expect(half.drive).toEqual(full.drive);
    const resistance =
      0.5 * 1.225 * redHatchback.dragArea * 10 ** 2 +
      redHatchback.rollingCoeff * redHatchback.mass * 9.81;
    const fullForce = ((full.speed - 10) / CAR_STEP_SECONDS) * redHatchback.mass + resistance;
    const halfForce = ((half.speed - 10) / CAR_STEP_SECONDS) * redHatchback.mass + resistance;
    expect(halfForce / fullForce).toBeCloseTo(0.5, 9);
    // Without gas the ground does not matter: engine braking and resistance stay.
    expect(stepCar(rolling, idle, redHatchback, 0.5)).toEqual(coast);
  });

  test("the default is the full carriageway force, so REQ-006 is unchanged", () => {
    const gas = { ...idle, throttle: 1 };
    expect(stepCar({ ...parked, speed: 5 }, gas)).toEqual(
      stepCar({ ...parked, speed: 5 }, gas, redHatchback, 1),
    );
    expect(ticksTo(50 * KMH, 1).ticks).toBe(210);
  });

  test("0 to 50 km/h takes twice as long off the road (2.0 ±5 %)", () => {
    const road = ticksTo(50 * KMH, surfaceTraction("carriageway"));
    const grass = ticksTo(50 * KMH, surfaceTraction("other"));
    expect(road.ticks).toBe(210);
    expect(grass.ticks).toBe(436);
    const ratio = grass.ticks / road.ticks;
    expect(ratio).toBeGreaterThanOrEqual(1.9);
    expect(ratio).toBeLessThanOrEqual(2.1);
    expect(grass.distance / road.distance).toBeCloseTo(ratio, 1);
  });

  test("braking from 100 km/h stops in the same distance on every ground", () => {
    const fast = { ...parked, speed: 100 * KMH };
    const stops = [1, 0.5].map((traction) => {
      let car: CarState = fast;
      for (let tick = 0; tick < 60 * 5; tick++) {
        car = stepCar(car, { ...idle, throttle: 1, brake: true }, redHatchback, traction);
      }
      return car;
    });
    expect(stops[0]?.speed).toBe(0);
    expect(stops[1]).toEqual(stops[0]);
    expect(stops[0]?.z).toBeGreaterThanOrEqual(38);
    expect(stops[0]?.z).toBeLessThanOrEqual(42);
  });
});
