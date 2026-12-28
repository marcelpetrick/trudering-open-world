// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Riding the bicycle (REQ-093), as pure rules: the crank, the lean, the feet, the bump that nobody
 * falls from, and the pose of the rider for src/character/ik.ts. bicycleRide.ts uses them.
 */
import {
  ANKLE_HEIGHT,
  CHEST_UP,
  CLAVICLE_OUT,
  FOREARM,
  HIP_HALF_WIDTH,
  SHOULDER_OUT,
  SHOULDER_UP,
  SIDES,
  SPINE_UP,
  UPPER_ARM,
} from "../character/dimensions";
import { createFigurePose, type ArmPose, type FigurePose } from "../character/pose";
import type { CarInput, CarState } from "./physics";

/** Sizes (m) that the rider, the model and the numbers of the bicycle share; +z is ahead. */
export const BICYCLE = {
  wheelRadius: 0.25,
  /** Turns of the wheel for one turn of the crank. */
  gear: 2.4,
  crank: { y: 0.27, z: 0.02, length: 0.13 },
  /** The left grip, straight ahead. */
  grip: { x: 0.24, y: 0.93, z: 0.25 },
  /** The bar turns around the head tube: a point of it, and how far (rad) its top leans back. */
  head: { y: 0.56, z: 0.345, lean: Math.atan(0.3) },
} as const;

/**
 * How a hand holds its grip: the fingers point ahead and down by `tilt` (rad). The middle of the grip
 * lies this far (m) under the palm and this far from the wrist towards the fingers.
 */
export const GRASP = { tilt: 0.25, palm: 0.033, fingers: 0.09 } as const;

export interface Pedal {
  /** Angle of the crank (rad), not wrapped: the right pedal is up at 0 and ahead at π / 2. */
  readonly crank: number;
  /** Angle that the wheels have rolled (rad), not wrapped. */
  readonly wheel: number;
  /** Lean (rad), positive to the left (+x): a model shows it with rotation.z = -lean. */
  readonly lean: number;
  /** Seconds that the bump still lasts, or 0. */
  readonly bump: number;
  readonly state: "stand" | "pedal" | "coast" | "back" | "bump";
  /** How far each foot is down, from 0 on its pedal to 1 on the ground. */
  readonly left: number;
  readonly right: number;
  /** How far the feet on the ground walk the bicycle back, from 0 to 1. */
  readonly push: number;
}

const DEG = Math.PI / 180;
const GRAVITY = 9.81;
/** The rider pedals above the first speed, and stands below the second one without gas (m/s). */
const PEDAL_SPEED = 0.2;
const STAND_SPEED = 0.3;
/** The legs turn the crank at most 120 times a minute (rad/s); the wheels may be faster (REQ-085). */
const MOST_CADENCE = (120 * 2 * Math.PI) / 60;
/** Coasting, the crank turns on to level in at most 0.3 s (rad/s). */
const LEVEL_RATE = Math.PI / 0.3;
const MOST_LEAN = 25 * DEG;
const STAND_LEAN = 4 * DEG;
/** The lean follows the turn at this rate (1/s). */
const LEAN_RATE = 8;
/** A slow bicycle wobbles by this angle (rad) at this rate (Hz), up to this speed (m/s). */
const WOBBLE = 2 * DEG;
const WOBBLE_RATE = 1.2;
const WOBBLE_SPEED = 4 / 3.6;
/** The wobble comes and goes over this much speed (m/s). */
const WOBBLE_FADE = 0.3;
/** Share of the lean that is shown with reduced motion. */
const CALM_LEAN = 0.6;
/** Losing more speed than this (m/s) in one step of 1/60 s is a bump. The brake takes 0.067. */
const BUMP_DROP = 1.5;
const BUMP_SECONDS = 1;
const HOP_HEIGHT = 0.06;
const HOP_SECONDS = 0.3;
/** The bar turns by this angle (rad) in a bump: this quickly (s), and back in the last seconds. */
const BUMP_TURN = 20 * DEG;
const TURN_IN = 0.15;
const TURN_BACK = 0.3;
/** The arms reach the grips up to this turn of the bar (rad). */
const MOST_BAR = 0.45;
/** A foot goes from the pedal to the ground, or back, at this rate (1/s). */
const FOOT_RATE = 5;

/** The bicycle at rest: the right pedal is ahead, the left foot is on the ground. */
export const restingPedal: Pedal = {
  crank: Math.PI / 2,
  wheel: 0,
  lean: STAND_LEAN,
  bump: 0,
  state: "stand",
  left: 1,
  right: 0,
  push: 0,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function stateOf(speed: number, bump: number, input: CarInput): Pedal["state"] {
  if (bump > 0) return "bump";
  if (speed < 0) return "back";
  if (input.throttle > 0 && !input.brake && !input.handbrake && speed > PEDAL_SPEED) return "pedal";
  return speed < STAND_SPEED ? "stand" : "coast";
}

function stepCrank(crank: number, speed: number, state: Pedal["state"], dt: number): number {
  if (state === "pedal")
    return crank + Math.min(speed / BICYCLE.wheelRadius / BICYCLE.gear, MOST_CADENCE) * dt;
  if (state === "back" || state === "bump") return crank;
  // The next place with both pedals level; the small number keeps a level crank where it is.
  const half = Math.ceil((crank - Math.PI / 2) / Math.PI - 1e-9);
  return Math.min(Math.PI / 2 + half * Math.PI, crank + LEVEL_RATE * dt);
}

/** The lean that the rider goes to: into the turn while riding, else on the feet. */
function leanAim(state: Pedal["state"], lateralAccel: number): number {
  if (state === "stand") return STAND_LEAN;
  if (state === "back" || state === "bump") return 0;
  return clamp(Math.atan(lateralAccel / GRAVITY), -MOST_LEAN, MOST_LEAN);
}

/**
 * Advance the rider after one step of the bicycle. car is its new state and before its speed (m/s)
 * in the step before. Call it once per step of 1/60 s: a bump is a loss of speed in one such step.
 * After a jump of the place (reset, call, change of the vehicle) give before = 0.
 */
export function stepPedal(
  pedal: Pedal,
  car: CarState,
  input: CarInput,
  before: number,
  dt: number,
): Pedal {
  const { speed } = car;
  const bump = before - speed > BUMP_DROP ? BUMP_SECONDS : Math.max(0, pedal.bump - dt);
  const state = stateOf(speed, bump, input);
  const aim = leanAim(state, car.tyres?.lateralAccel ?? 0);
  const move = (value: number, on: boolean) =>
    clamp(value + (on ? FOOT_RATE : -FOOT_RATE) * dt, 0, 1);
  const bothDown = state === "back" || state === "bump";
  return {
    crank: stepCrank(pedal.crank, speed, state, dt),
    wheel: pedal.wheel + (speed / BICYCLE.wheelRadius) * dt,
    lean: aim + (pedal.lean - aim) * Math.exp(-LEAN_RATE * dt),
    bump,
    state,
    left: move(pedal.left, bothDown || state === "stand"),
    right: move(pedal.right, bothDown),
    push: move(pedal.push, state === "back"),
  };
}

/** What the player asks for: in a bump there is no gas and the brake holds the bicycle. */
export function rideInput(pedal: Pedal, input: CarInput): CarInput {
  return pedal.bump > 0 ? { ...input, throttle: 0, brake: true } : input;
}

/**
 * The lean (rad, to the left) to show at a time (s): a slow bicycle wobbles. With reduced motion
 * (calm) it leans less and does not wobble.
 */
export function shownLean(pedal: Pedal, speed: number, seconds: number, calm: boolean): number {
  if (calm) return pedal.lean * CALM_LEAN;
  const share = Math.min(WOBBLE_SPEED - speed, speed - PEDAL_SPEED) / WOBBLE_FADE;
  const wobble = WOBBLE * Math.sin(2 * Math.PI * WOBBLE_RATE * seconds);
  return pedal.lean + wobble * clamp(share, 0, 1);
}

/** Height (m) of the bicycle above the ground: it hops once at the start of a bump. */
export function bumpHop(pedal: Pedal): number {
  return HOP_HEIGHT * Math.sin(Math.PI * Math.min(1, (BUMP_SECONDS - pedal.bump) / HOP_SECONDS));
}

/** Turn (rad, to the left) of the bar and the front wheel in the picture, for the wheels' own turn. */
export function barTurn(pedal: Pedal, roadSteer: number): number {
  const elapsed = BUMP_SECONDS - pedal.bump;
  const share = clamp(Math.min(elapsed / TURN_IN, pedal.bump / TURN_BACK), 0, 1);
  return clamp(roadSteer + BUMP_TURN * share, -MOST_BAR, MOST_BAR);
}

/** The middle of the hips on the saddle (m), and the tilt of the trunk (rad). */
const SEAT = { y: 0.84, z: -0.2 };
const TRUNK = 18 * DEG;
/** The ankle above and behind the axle of its pedal: the ball of the foot stands on it (m). */
const ON_PEDAL = { up: ANKLE_HEIGHT + 0.02, back: 0.09 };
/** A foot on the ground (m): beside the frame, a little ahead of the saddle. */
const ON_GROUND = { x: 0.2, z: -0.05, yaw: 0.15 };
/** Rolling back, the feet take turns in steps of this length and height (m). */
const STRIDE = 0.35;
const STRIDE_LIFT = 0.06;
/** The wrist above and behind the middle of its grip (m). */
const WRIST = {
  up: GRASP.palm * Math.cos(GRASP.tilt) + GRASP.fingers * Math.sin(GRASP.tilt),
  back: GRASP.fingers * Math.cos(GRASP.tilt) - GRASP.palm * Math.sin(GRASP.tilt),
};
/** How applyPose in src/character/ik.ts moves the collarbone with the arm; keep both the same. */
const CLAVICLE_SWING = 0.12;
const CLAVICLE_LIFT = 0.3;
const CLAVICLE_REST = 0.15;
/** The collarbone moves the shoulder a little, so the arm is solved this many times. */
const ARM_ROUNDS = 5;

/**
 * Turns an arm so that its wrist comes to a point in the frame of the trunk, seen from the root of
 * the collarbone: x outwards, y up the trunk, z ahead. Shoulder and elbow bend in one plane.
 */
function reachFor(x: number, y: number, z: number, arm: ArmPose): void {
  let pitch = 0;
  let roll = 0;
  let elbow = 0;
  for (let round = 0; round < ARM_ROUNDS; round++) {
    const yaw = -CLAVICLE_SWING * pitch;
    const lift = CLAVICLE_LIFT * Math.max(0, roll - CLAVICLE_REST);
    // The point as the turned collarbone sees it, from the shoulder at its end.
    const side = x * Math.cos(yaw) - z * Math.sin(yaw);
    const ahead = x * Math.sin(yaw) + z * Math.cos(yaw);
    const out = side * Math.cos(lift) + y * Math.sin(lift) - (SHOULDER_OUT - CLAVICLE_OUT);
    const up = y * Math.cos(lift) - side * Math.sin(lift);
    const reach = out ** 2 + up ** 2 + ahead ** 2;
    const cosElbow = (reach - UPPER_ARM ** 2 - FOREARM ** 2) / (2 * UPPER_ARM * FOREARM);
    elbow = Math.acos(cosElbow);
    // The wrist lies this far along the upper arm and this far in front of it.
    const along = UPPER_ARM + FOREARM * cosElbow;
    const front = FOREARM * Math.sin(elbow);
    const spread = Math.asin(out / along);
    pitch = Math.atan2(ahead, -up) - Math.atan2(front, along * Math.cos(spread));
    // applyPose gives the shoulder the roll without the lift of the collarbone.
    roll =
      spread <= CLAVICLE_REST
        ? spread
        : (spread - CLAVICLE_LIFT * CLAVICLE_REST) / (1 - CLAVICLE_LIFT);
  }
  Object.assign(arm, { pitch, roll, elbow, wrist: 0 });
}

/**
 * Writes the pose of the rider into out, in the frame of the bicycle: x to the left, y up from
 * the ground between the wheels, z ahead, leaning with the frame. lean is the lean that is shown
 * and bar the turn from barTurn.
 */
export function ridePose(
  pedal: Pedal,
  lean: number,
  bar: number,
  out: FigurePose = createFigurePose(),
): FigurePose {
  Object.assign(out.pelvis, { x: 0, y: SEAT.y, z: SEAT.z, pitch: TRUNK, yaw: 0, roll: 0 });
  Object.assign(out.spine, { pitch: 0, yaw: 0, roll: 0 });
  Object.assign(out.chest, { pitch: 0, yaw: 0, roll: 0 });
  Object.assign(out.head, { pitch: -TRUNK, yaw: 0, roll: 0 });
  const { crank, grip, head, wheelRadius } = BICYCLE;
  const turn = clamp(bar, -MOST_BAR, MOST_BAR);
  // The wrist with the bar straight, from the point of the head tube: along the tube and ahead of it.
  const [tubeUp, tubeBack] = [Math.cos(head.lean), Math.sin(head.lean)];
  const [wristUp, wristAhead] = [grip.y + WRIST.up - head.y, grip.z - WRIST.back - head.z];
  const along = wristUp * tubeUp - wristAhead * tubeBack;
  const before = wristUp * tubeBack + wristAhead * tubeUp;
  const steps = -(pedal.wheel * wheelRadius) / STRIDE;
  for (const index of [0, 1] as const) {
    const side = SIDES[index];
    const down = index === 0 ? pedal.left : pedal.right;
    // The right pedal stands at the angle of the crank, the left one opposite.
    const angle = pedal.crank + (1 - index) * Math.PI;
    const pedalY = crank.y + crank.length * Math.cos(angle) + ON_PEDAL.up;
    const pedalZ = crank.z + crank.length * Math.sin(angle) - ON_PEDAL.back;
    // In the first half of its two steps a foot stays on the ground, in the second one it returns.
    const step = (((steps + index) % 2) + 2) % 2;
    const planted = step < 1;
    const swing = planted ? step - 0.5 : 1.5 - step;
    const lifted = planted ? 0 : STRIDE_LIFT * Math.sin(Math.PI * (step - 1));
    const groundX = side * ON_GROUND.x;
    // The ground is higher on the side that the bicycle leans to.
    const groundY = ANKLE_HEIGHT + groundX * Math.tan(lean) + lifted * pedal.push;
    const groundZ = ON_GROUND.z + swing * STRIDE * pedal.push;
    const mix = (a: number, b: number) => a + (b - a) * down;
    Object.assign(out.feet[index], {
      x: mix(side * HIP_HALF_WIDTH, groundX),
      y: mix(pedalY, groundY),
      z: mix(pedalZ, groundZ),
      pitch: 0,
      yaw: side * ON_GROUND.yaw * down,
      toe: 0,
    });

    // The wrist turns with the bar, then goes into the frame of the tilted trunk.
    const wristX = grip.x * Math.cos(turn) + side * before * Math.sin(turn);
    const turned = before * Math.cos(turn) - side * grip.x * Math.sin(turn);
    const rise = head.y + along * tubeUp + turned * tubeBack - SEAT.y;
    const ahead = head.z - along * tubeBack + turned * tubeUp - SEAT.z;
    reachFor(
      wristX - CLAVICLE_OUT,
      rise * Math.cos(TRUNK) + ahead * Math.sin(TRUNK) - SPINE_UP - CHEST_UP - SHOULDER_UP,
      ahead * Math.cos(TRUNK) - rise * Math.sin(TRUNK),
      out.arms[index],
    );
  }
  return out;
}
