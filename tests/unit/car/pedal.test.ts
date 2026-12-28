// SPDX-License-Identifier: GPL-3.0-or-later
import { Group, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  BICYCLE,
  barTurn,
  bumpHop,
  restingPedal,
  ridePose,
  rideInput,
  shownLean,
  stepPedal,
  type Pedal,
} from "../../../src/car/pedal";
import { CAR_STEP_SECONDS, stepCar, type CarInput, type CarState } from "../../../src/car/physics";
import { redHatchback, type VehicleSpec } from "../../../src/car/spec";
import { applyPose } from "../../../src/character/ik";
import { createFigurePose } from "../../../src/character/pose";
import { ANKLE_HEIGHT, SHIN, THIGH, createRig } from "../../../src/character/rig";

const DEG = Math.PI / 180;
const STEP = CAR_STEP_SECONDS;
const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const gas: CarInput = { ...idle, throttle: 1 };

const at = (speed: number, lateralAccel = 0): CarState => ({
  x: 0,
  z: 0,
  heading: 0,
  speed,
  steerAngle: 0,
  tyres: {
    yawRate: 0,
    lateralAccel,
    slipAngle: 0,
    frontSlip: 0,
    rearSlip: 0,
    rearLocked: false,
    roadSteer: 0,
  },
});

/** Ride for some seconds at one speed. */
function ride(pedal: Pedal, seconds: number, car: CarState, input: CarInput, rate = 60): Pedal {
  const steps = Math.round(seconds * rate);
  for (let i = 0; i < steps; i++) {
    pedal = stepPedal(pedal, car, input, car.speed, seconds / steps);
  }
  return pedal;
}

/** The part of the numbers of the bicycle (REQ-093) that its bumps and turns need. */
const bicycle: VehicleSpec = {
  ...redHatchback,
  wheelBase: 0.92,
  rearAxleOffset: 0.46,
  wheelRadius: 0.25,
  mass: 90,
  massHeight: 0.3,
  yawRadius: 0.5,
  maxSpeed: 22 / 3.6,
  brakeDecel: 4,
  rearBrakeUse: 1,
  handbrakeDecel: 4,
  gripLimit: 7,
  tractionLimit: 7,
  maxSteerAngle: 0.7,
  steerSpeed: 3,
  steerAccel: 3.2,
};

describe("what the rider does (REQ-093)", () => {
  const state = (speed: number, input: CarInput) =>
    stepPedal(restingPedal, at(speed), input, speed, STEP).state;

  it("pedals with gas above 0.2 m/s", () => {
    expect(state(0.21, gas)).toBe("pedal");
    expect(state(0.2, gas)).toBe("stand");
    expect(state(6, { ...idle, throttle: 0.05 })).toBe("pedal");
  });

  it("coasts without gas, with reverse gas and with either brake, and stands below 0.3 m/s", () => {
    expect(state(0.3, idle)).toBe("coast");
    expect(state(0.29, idle)).toBe("stand");
    expect(state(3, { ...idle, throttle: -1 })).toBe("coast");
    expect(state(3, { ...gas, brake: true })).toBe("coast");
    expect(state(3, { ...gas, handbrake: true })).toBe("coast");
    expect(state(0.25, { ...gas, brake: true })).toBe("stand");
  });

  it("pushes with the feet when it rolls back", () => {
    expect(state(-0.1, { ...idle, throttle: -1 })).toBe("back");
    expect(state(0, { ...idle, throttle: -1 })).toBe("stand");
  });
});

describe("the crank and the wheels (REQ-093)", () => {
  it("turns the crank 97 times a minute at 22 km/h, the wheels 2.4 times as often", () => {
    const turned = ride(restingPedal, 60, at(22 / 3.6), gas);
    expect((turned.crank - restingPedal.crank) / (2 * Math.PI)).toBeCloseTo(97.26, 1);
    expect(turned.wheel / (turned.crank - restingPedal.crank)).toBeCloseTo(2.4, 9);
    expect(turned.wheel).toBeCloseTo((22 / 3.6 / 0.25) * 60, 6);
  });

  it("turns the crank at most 120 times a minute, however fast the boost makes the wheels (REQ-085)", () => {
    const turns = (kmh: number) =>
      (ride(restingPedal, 60, at(kmh / 3.6), gas).crank - restingPedal.crank) / (2 * Math.PI);
    expect(turns(25)).toBeCloseTo(110.5, 1);
    expect(turns(35)).toBeCloseTo(120, 9);
    expect(ride(restingPedal, 60, at(35 / 3.6), gas).wheel).toBeCloseTo((35 / 3.6 / 0.25) * 60, 6);
  });

  it("turns the crank on to level within 0.3 s when coasting, while the wheels go on", () => {
    for (const crank of [0, 1, Math.PI / 2 + 0.01, 3, 4.5, 6, 40]) {
      const early = ride({ ...restingPedal, crank }, 0.05, at(4), idle);
      expect(early.crank).toBeGreaterThan(crank);
      const level = ride({ ...restingPedal, crank }, 0.32, at(4), idle);
      expect(level.crank - crank).toBeGreaterThan(0);
      expect(level.crank - crank).toBeLessThan(Math.PI);
      // Level: both pedals at the height of the axle.
      expect(Math.cos(level.crank)).toBeCloseTo(0, 9);
      const later = ride(level, 2, at(4), idle);
      expect(later.crank).toBeCloseTo(level.crank, 9);
      expect(later.wheel - level.wheel).toBeCloseTo((4 / 0.25) * 2, 6);
    }
  });

  it("rolls the wheels back and leaves the crank when the feet push back", () => {
    const back = ride({ ...restingPedal, crank: 1 }, 1, at(-1), idle);
    expect(back.wheel).toBeCloseTo(-4, 9);
    expect(back.crank).toBe(1);
  });
});

describe("the lean (REQ-093)", () => {
  it("leans into the turn: to the left (+x) when the bicycle turns left", () => {
    let car: CarState = { x: 0, z: 0, heading: 0, speed: 4, steerAngle: 0 };
    let pedal = restingPedal;
    for (let i = 0; i < 60; i++) {
      const next = stepCar(car, { ...gas, steer: 1 }, bicycle);
      pedal = stepPedal(pedal, next, gas, car.speed, STEP);
      car = next;
    }
    expect(car.x).toBeGreaterThan(0.5);
    expect(pedal.lean).toBeGreaterThan(10 * DEG);
    expect(pedal.lean).toBeLessThanOrEqual(25 * DEG);
    expect(pedal.state).toBe("pedal");
  });

  it("comes to atan(a / g), at most 25°, on both sides", () => {
    const steady = (side: number) => ride(restingPedal, 3, at(4, side), gas).lean;
    expect(steady(2)).toBeCloseTo(Math.atan(2 / 9.81), 6);
    expect(steady(-2)).toBeCloseTo(-Math.atan(2 / 9.81), 6);
    expect(steady(7)).toBeCloseTo(25 * DEG, 6);
    expect(steady(-7)).toBeCloseTo(-25 * DEG, 6);
  });

  it("follows at 8 / s at every rate of the steps", () => {
    const upright = { ...restingPedal, lean: 0 };
    for (const rate of [30, 60, 144]) {
      const lean = ride(upright, 1 / 6, at(4, 2), gas, rate).lean;
      expect(lean).toBeCloseTo(Math.atan(2 / 9.81) * (1 - Math.exp(-8 / 6)), 9);
    }
  });

  it("rests 4° to the left, and is upright without tyres, in a bump and when it rolls back", () => {
    expect(restingPedal.lean).toBeCloseTo(4 * DEG, 12);
    expect(ride({ ...restingPedal, lean: 0 }, 3, at(0), idle).lean).toBeCloseTo(4 * DEG, 9);
    const { x, z, heading, speed, steerAngle } = at(4);
    expect(ride(restingPedal, 3, { x, z, heading, speed, steerAngle }, gas).lean).toBeCloseTo(0, 9);
    expect(ride(restingPedal, 3, at(-1, 3), idle).lean).toBeCloseTo(0, 9);
    const bumped = stepPedal({ ...restingPedal, lean: 0.4 }, at(0, 3), idle, 6, 10);
    expect(bumped.lean).toBeCloseTo(0, 9);
  });

  it("wobbles by 2° at 1.2 Hz between standing and 4 km/h", () => {
    const pedal = { ...restingPedal, state: "pedal", lean: 0.1 } as const;
    const quarter = 1 / 1.2 / 4;
    expect(shownLean(pedal, 0.6, quarter, false)).toBeCloseTo(0.1 + 2 * DEG, 12);
    expect(shownLean(pedal, 0.6, 3 * quarter, false)).toBeCloseTo(0.1 - 2 * DEG, 12);
    // It fades in and out over 0.3 m/s, so the picture never jumps.
    expect(shownLean(pedal, 0.35, quarter, false)).toBeCloseTo(0.1 + 1 * DEG, 12);
    expect(shownLean(pedal, 4 / 3.6 - 0.15, quarter, false)).toBeCloseTo(0.1 + 1 * DEG, 12);
    for (const speed of [-1, 0, 0.2, 4 / 3.6, 5]) {
      expect(shownLean(pedal, speed, quarter, false)).toBe(0.1);
    }
  });

  it("shows 60 % of the lean and no wobble with reduced motion", () => {
    expect(shownLean({ ...restingPedal, lean: 0.3 }, 0.6, 0.2, true)).toBeCloseTo(0.18, 12);
  });
});

describe("the bump that nobody falls from (REQ-093)", () => {
  it("begins above a loss of 1.5 m/s in one step, not when the player brakes", () => {
    const drop = (before: number, speed: number) =>
      stepPedal(restingPedal, at(speed), idle, before, STEP).bump;
    expect(drop(6, 0)).toBe(1);
    expect(drop(3, 1.49)).toBe(1);
    expect(drop(3, 1.5)).toBe(0);
    // Thrown back from a wall, or pushed back by a car while it stands.
    expect(drop(2, -0.5)).toBe(1);
    expect(drop(0, -2)).toBe(1);
    // A place that jumped comes with before = 0. A push from behind is no bump.
    expect(drop(0, 0)).toBe(0);
    expect(drop(0, 4)).toBe(0);

    let car: CarState = { x: 0, z: 0, heading: 0, speed: 22 / 3.6, steerAngle: 0 };
    for (let i = 0; i < 120; i++) {
      const next = stepCar(car, { ...idle, brake: true }, bicycle);
      expect(stepPedal(restingPedal, next, idle, car.speed, STEP).bump).toBe(0);
      car = next;
    }
    expect(car.speed).toBe(0);
  });

  it("lasts 1.0 s, starts again at a new bump, and then the rider goes on", () => {
    let pedal = stepPedal(restingPedal, at(0), gas, 6, STEP);
    expect(pedal.state).toBe("bump");
    pedal = ride(pedal, 58 / 60, at(1), gas);
    expect(pedal.state).toBe("bump");
    expect(stepPedal(pedal, at(0), gas, 6, STEP).bump).toBe(1);
    pedal = ride(pedal, 3 / 60, at(1), gas);
    expect(pedal).toMatchObject({ bump: 0, state: "pedal" });
  });

  it("takes the gas away and holds the brake for that second, and only then", () => {
    const bumped = stepPedal(restingPedal, at(0), gas, 6, STEP);
    const input = { ...gas, steer: 0.5 };
    expect(rideInput(bumped, input)).toEqual({
      throttle: 0,
      steer: 0.5,
      brake: true,
      handbrake: false,
    });
    expect(rideInput(restingPedal, input)).toBe(input);
  });

  it("hops 0.06 m once and lands", () => {
    const hop = (elapsed: number) => bumpHop({ ...restingPedal, bump: 1 - elapsed });
    expect(hop(0)).toBe(0);
    expect(hop(0.15)).toBeCloseTo(0.06, 12);
    expect(hop(0.3)).toBeCloseTo(0, 12);
    expect(hop(0.6)).toBeCloseTo(0, 12);
    expect(bumpHop(restingPedal)).toBeCloseTo(0, 12);
  });

  it("turns the bar by 20° in the bump, and never more than 0.45 rad in the picture", () => {
    const turn = (elapsed: number) => barTurn({ ...restingPedal, bump: 1 - elapsed }, 0);
    expect(turn(0)).toBe(0);
    expect(turn(0.075)).toBeCloseTo(10 * DEG, 12);
    expect(turn(0.5)).toBeCloseTo(20 * DEG, 12);
    expect(turn(0.85)).toBeCloseTo(10 * DEG, 12);
    expect(barTurn(restingPedal, 0.3)).toBe(0.3);
    expect(barTurn(restingPedal, 0.7)).toBe(0.45);
    expect(barTurn(restingPedal, -0.7)).toBe(-0.45);
    expect(barTurn({ ...restingPedal, bump: 0.5 }, 0.3)).toBe(0.45);
  });
});

describe("the pose on the bicycle (REQ-093)", () => {
  const rig = createRig();
  const root = new Group();
  root.add(rig.mesh);
  const spot = new Vector3();
  const pedalling: Pedal = { ...restingPedal, state: "pedal", lean: 0, left: 0, right: 0 };
  const turns = Array.from({ length: 73 }, (_, i) => (i * 2 * Math.PI) / 72);

  function show(pedal: Pedal, lean = pedal.lean, bar = 0) {
    applyPose(rig, ridePose(pedal, lean, bar));
    root.updateMatrixWorld(true);
  }
  /** Bend of a knee in degrees, on the bones. */
  function knee(side: 0 | 1): number {
    const leg = rig.legs[side];
    const hip = leg.thigh.getWorldPosition(new Vector3());
    const reach = hip.distanceTo(leg.foot.getWorldPosition(new Vector3()));
    const cos = (THIGH ** 2 + SHIN ** 2 - reach ** 2) / (2 * THIGH * SHIN);
    return 180 - Math.acos(cos) / DEG;
  }

  it("keeps the feet on opposite sides of the crank, on their pedals", () => {
    for (const turn of turns) {
      const { feet } = ridePose({ ...pedalling, crank: turn }, 0, 0);
      const middle = { y: (feet[0].y + feet[1].y) / 2, z: (feet[0].z + feet[1].z) / 2 };
      expect(middle.y).toBeCloseTo(BICYCLE.crank.y + 0.1, 9);
      expect(middle.z).toBeCloseTo(BICYCLE.crank.z - 0.09, 9);
      expect(Math.hypot(feet[1].y - middle.y, feet[1].z - middle.z)).toBeCloseTo(0.13, 9);
      // The crank turns as the wheels do: from the top to the front.
      expect(feet[1].y - middle.y).toBeCloseTo(0.13 * Math.cos(turn), 9);
      expect(feet[1].z - middle.z).toBeCloseTo(0.13 * Math.sin(turn), 9);
      expect(feet[0].x).toBe(-feet[1].x);
      expect(feet[0].x).toBeGreaterThan(0);
    }
  });

  it("bends the knees in turn between about 90° and 132°, at most 0.82 m high", () => {
    const bends: [number[], number[]] = [[], []];
    let highest = 0;
    for (const crank of turns) {
      show({ ...pedalling, crank });
      for (const side of [0, 1] as const) {
        bends[side].push(knee(side));
        highest = Math.max(highest, rig.legs[side].shin.getWorldPosition(spot).y);
        const ankle = rig.legs[side].foot.getWorldPosition(new Vector3());
        const foot = ridePose({ ...pedalling, crank }, 0, 0).feet[side];
        expect(ankle.distanceTo(new Vector3(foot.x, foot.y, foot.z))).toBeLessThan(1e-6);
      }
    }
    for (const side of bends) {
      expect(Math.min(...side)).toBeGreaterThan(88);
      expect(Math.min(...side)).toBeLessThan(92);
      expect(Math.max(...side)).toBeGreaterThan(130);
      expect(Math.max(...side)).toBeLessThan(134);
    }
    expect(highest).toBeCloseTo(0.82, 1);
    // One knee is up while the other is down.
    expect(bends[0][0]).toBeCloseTo(bends[1][36] ?? NaN, 6);
    expect(Math.abs((bends[0][0] ?? NaN) - (bends[1][0] ?? NaN))).toBeGreaterThan(35);
  });

  it("holds both grips over every turn of the bar", () => {
    for (let bar = -0.45; bar <= 0.4501; bar += 0.05) {
      show(pedalling, 0, bar);
      const elbows: number[] = [];
      for (const side of [0, 1] as const) {
        const across = side === 0 ? 0.24 : -0.24;
        // The wrist is 0.054 m above and 0.079 m behind the grip, and turns with the bar around the
        // head tube, which leans back by 0.3 m in 1 m.
        const tube = new Vector3(0, 0.56, 0.345);
        const wrist = new Vector3(across, 0.93 + 0.0542, 0.25 - 0.079)
          .sub(tube)
          .applyAxisAngle(new Vector3(0, 1, -0.3).normalize(), bar)
          .add(tube);
        rig.arms[side].hand.getWorldPosition(spot);
        expect(spot.distanceTo(wrist)).toBeLessThan(0.002);
        elbows.push(-rig.arms[side].fore.rotation.x / DEG);
      }
      expect(Math.min(...elbows)).toBeGreaterThan(30);
      expect(Math.max(...elbows)).toBeLessThan(110);
    }
  });

  it("stays a pose when the bar turns too far", () => {
    for (const arm of ridePose(pedalling, 0, 1.5).arms) {
      for (const value of [arm.pitch, arm.roll, arm.elbow]) expect(value).toBeTypeOf("number");
      expect(Number.isFinite(arm.pitch + arm.roll + arm.elbow)).toBe(true);
    }
  });

  it("sits on the saddle with the trunk at 18° and a level head", () => {
    const pose = ridePose(pedalling, 0, 0);
    expect(pose.pelvis).toEqual({ x: 0, y: 0.84, z: -0.2, pitch: 18 * DEG, yaw: 0, roll: 0 });
    expect(pose.head.pitch).toBeCloseTo(-18 * DEG, 12);
  });

  it("stands with the left foot on the ground and the right one on its pedal", () => {
    show(restingPedal);
    // The bicycle leans 4° to the left around the line where its wheels touch the ground.
    root.rotation.z = -restingPedal.lean;
    root.updateMatrixWorld(true);
    const left = rig.legs[0].foot.getWorldPosition(new Vector3());
    root.rotation.z = 0;
    expect(left.y).toBeCloseTo(ANKLE_HEIGHT, 2);
    expect(left.x).toBeGreaterThan(0.15);
    const right = ridePose(restingPedal, restingPedal.lean, 0).feet[1];
    expect(right.y).toBeCloseTo(BICYCLE.crank.y + 0.1, 9);
    expect(right.z).toBeCloseTo(BICYCLE.crank.z - 0.09 + 0.13, 9);
  });

  it("puts both feet down in a bump and takes them up again when it rides on", () => {
    let pedal = ride(stepPedal(pedalling, at(0), idle, 6, STEP), 0.3, at(0), idle);
    expect([pedal.left, pedal.right]).toEqual([1, 1]);
    for (const foot of ridePose(pedal, 0, 0).feet) expect(foot.y).toBeCloseTo(ANKLE_HEIGHT, 9);
    pedal = ride(pedal, 1.2, at(2), gas);
    expect([pedal.left, pedal.right, pedal.state]).toEqual([0, 0, "pedal"]);
  });

  it("pushes back with one foot after the other, in steps of 0.35 m", () => {
    const rolling = ride(pedalling, 1, at(-0.7), idle);
    const planted: number[] = [];
    let bothDown = 0;
    let before = ridePose(rolling, 0, 0);
    let pedal = rolling;
    for (let i = 0; i < 60; i++) {
      pedal = stepPedal(pedal, at(-0.7), idle, -0.7, STEP);
      const pose = ridePose(pedal, 0, 0);
      const down = pose.feet.map((foot) => foot.y < ANKLE_HEIGHT + 1e-6);
      for (const side of [0, 1] as const) {
        if (!down[side] || before.feet[side].y > ANKLE_HEIGHT + 1e-6) continue;
        // A planted foot stays on its place while the bicycle rolls back over it.
        expect(pose.feet[side].z - before.feet[side].z).toBeCloseTo(0.7 * STEP, 9);
        planted.push(side);
      }
      // The feet push in turn: one stands while the other one goes back.
      expect(down).toContain(true);
      if (down[0] && down[1]) bothDown++;
      expect(Math.max(...pose.feet.map((foot) => foot.y))).toBeLessThanOrEqual(
        ANKLE_HEIGHT + 0.0601,
      );
      before = pose;
    }
    // They change over once in each step of 0.35 m.
    expect(bothDown).toBeLessThanOrEqual(3);
    // In 0.7 m each foot has its turn.
    expect(planted.filter((side) => side === 0).length).toBeGreaterThan(25);
    expect(planted.filter((side) => side === 1).length).toBeGreaterThan(25);
  });

  it("never lets a foot jump, whatever the rider does", () => {
    const rides: [number, number, CarInput][] = [
      [0, 0.5, idle],
      [1.5, 1, gas],
      [6, 1, gas],
      [6, 0.5, idle],
      [2, 0.5, idle],
      [0, 0.5, idle],
      [-1, 1.3, idle],
      [0, 0.5, idle],
      [5, 0.5, gas],
      [0, 1.5, gas],
      [3, 0.7, gas],
    ];
    let pedal: Pedal = restingPedal;
    let before = 0;
    let feet = structuredClone(ridePose(pedal, 0, 0).feet);
    for (const [speed, seconds, input] of rides) {
      for (let i = 0; i < seconds * 60; i++) {
        pedal = stepPedal(pedal, at(speed), input, before, STEP);
        before = speed;
        const next = ridePose(pedal, 0, 0).feet;
        for (const side of [0, 1] as const) {
          const [a, b] = [feet[side], next[side]];
          expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.08);
        }
        feet = structuredClone(next);
      }
    }
  });

  it("writes into the pose it is given", () => {
    const out = createFigurePose();
    expect(ridePose(pedalling, 0.1, 0.2, out)).toBe(out);
    expect(out).toEqual(ridePose(pedalling, 0.1, 0.2));
  });
});
