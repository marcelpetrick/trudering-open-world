// SPDX-License-Identifier: GPL-3.0-or-later
import { gaitPose, spawnGait, stepGait, type GaitState } from "../character/gait";
import { createFigurePose, lerpPose, type FigurePose } from "../character/pose";
import type { ContainsPoint } from "./worldArea";

/**
 * Movement request: forward and strafe are -1, 0 or 1 from the keys, analog from the touch
 * stick (REQ-015). A request shorter than 1 walks slower; a longer one is capped at full speed.
 */
export interface MoveInput {
  forward: number;
  strafe: number;
  run: boolean;
}

/** What the walker needs from the world: collision response and ground height. */
export interface WalkerWorld {
  resolve(prevX: number, prevZ: number, x: number, z: number): { x: number; z: number };
  heightAt: (x: number, z: number) => number;
}

/** Keeps the walker and the pogo stick inside the area, including after collision pushes. */
export function limitWalker(
  resolve: WalkerWorld["resolve"],
  contains: ContainsPoint,
): WalkerWorld["resolve"] {
  return (prevX, prevZ, x, z) => {
    if (!contains(x, z)) return { x: prevX, z: prevZ };
    const free = resolve(prevX, prevZ, x, z);
    return contains(free.x, free.z) ? free : { x: prevX, z: prevZ };
  };
}

export interface WalkerState {
  x: number;
  y: number;
  z: number;
  /** Facing direction in radians; 0 faces +z, the direction is (sin, cos). */
  heading: number;
  vx: number;
  vz: number;
  /** Actual ground speed in m/s after collision. */
  speed: number;
  /** Turn rate of the heading in rad/s. */
  yawRate: number;
  /** Gait of the figure: step phase, blend weights and planted feet. */
  stride: GaitState;
}

export const WALK_SPEED = 1.4;
export const RUN_SPEED = 4;
/** Fixed simulation step: 60 Hz. */
export const STEP = 1 / 60;
/** Radius of the player capsule in metres. */
export const RADIUS = 0.3;
/** Velocity follows the request with this rate (1/s). */
const ACCELERATION = 10;
/** Below this speed without input the walker stops dead (m/s). */
const STOP_SPEED = 0.05;
/**
 * Stiffness of the turn spring in rad/s. The heading follows the move direction critically
 * damped: it eases in and out without overshoot, and a 180° turn ends within 2° in 0.47 s.
 */
const TURN_STIFFNESS = 14;

/** World velocity requested by the input, relative to the camera yaw. */
export function desiredVelocity(input: MoveInput, yaw: number): { x: number; z: number } {
  const length = Math.hypot(input.forward, input.strafe);
  if (length === 0) return { x: 0, z: 0 };
  const speed = ((input.run ? RUN_SPEED : WALK_SPEED) * Math.min(1, length)) / length;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return {
    x: (input.forward * sin - input.strafe * cos) * speed,
    z: (input.forward * cos + input.strafe * sin) * speed,
  };
}

export function spawnWalker(
  x: number,
  z: number,
  heading: number,
  world: WalkerWorld,
): WalkerState {
  return {
    x,
    y: world.heightAt(x, z),
    z,
    heading,
    vx: 0,
    vz: 0,
    speed: 0,
    yawRate: 0,
    stride: spawnGait(world.heightAt(x, z), { x, z, heading, turnRate: 0 }, (px, pz) =>
      world.heightAt(px, pz),
    ),
  };
}

/** Angle from a to b in (-π, π]. */
function turnAngle(a: number, b: number) {
  const turn = (b - a) % (2 * Math.PI);
  if (turn > Math.PI) return turn - 2 * Math.PI;
  if (turn <= -Math.PI) return turn + 2 * Math.PI;
  return turn;
}

/** One fixed 60 Hz step: accelerate, move, collide, snap to the ground, turn, step the gait. */
export function stepWalker(
  state: WalkerState,
  input: MoveInput,
  yaw: number,
  world: WalkerWorld,
): WalkerState {
  const target = desiredVelocity(input, yaw);
  const blend = Math.min(1, ACCELERATION * STEP);
  const idle = target.x === 0 && target.z === 0;
  const stop = idle && Math.hypot(state.vx, state.vz) * (1 - blend) < STOP_SPEED;
  const vx = stop ? 0 : state.vx + (target.x - state.vx) * blend;
  const vz = stop ? 0 : state.vz + (target.z - state.vz) * blend;
  const { x, z } = world.resolve(state.x, state.z, state.x + vx * STEP, state.z + vz * STEP);
  const moved = Math.hypot(x - state.x, z - state.z);
  const y = world.heightAt(x, z);

  // Exact step of the critically damped spring: offset from the target heading and turn rate.
  const offset = idle ? 0 : -turnAngle(state.heading, Math.atan2(target.x, target.z));
  const decay = Math.exp(-TURN_STIFFNESS * STEP);
  const pull = (state.yawRate + TURN_STIFFNESS * offset) * STEP;
  const yawRate = (state.yawRate - TURN_STIFFNESS * pull) * decay;
  const heading = state.heading + (offset + pull) * decay - offset;
  return {
    x,
    y,
    z,
    heading,
    vx: (x - state.x) / STEP,
    vz: (z - state.z) / STEP,
    speed: moved / STEP,
    yawRate,
    stride: stepGait(
      state.stride,
      { x: state.x, z: state.z, heading: state.heading, turnRate: state.yawRate, y: state.y },
      { x, z, heading, turnRate: yawRate, y },
      STEP,
      world.heightAt,
    ),
  };
}

/** Pose of the figure for the walker's gait; the ground speed sets the bank into turns. */
export function gaitSwing(stride: GaitState, speed: number): FigurePose {
  return gaitPose(stride, speed);
}

/** Shortest-way blend of two headings. */
function blendHeading(a: number, b: number, t: number) {
  return a + turnAngle(a, b) * t;
}

interface WalkerFrame {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** World height of the figure's own ground: the figure stands here with its pose. */
  figureY: number;
  pose: FigurePose;
}

const previousPose = createFigurePose();
const nextPose = createFigurePose();

/**
 * Walker drawn between two fixed steps: t = rest / STEP of the frame. Position and heading are
 * blended; the pose blends the two step poses. Pass out to reuse a frame.
 */
export function blendWalker(
  previous: WalkerState,
  next: WalkerState,
  t: number,
  out: WalkerFrame = { x: 0, y: 0, z: 0, heading: 0, figureY: 0, pose: createFigurePose() },
): WalkerFrame {
  out.x = previous.x + (next.x - previous.x) * t;
  out.y = previous.y + (next.y - previous.y) * t;
  out.z = previous.z + (next.z - previous.z) * t;
  out.figureY = previous.stride.base + (next.stride.base - previous.stride.base) * t;
  out.heading = blendHeading(previous.heading, next.heading, t);
  gaitPose(previous.stride, previous.speed, previousPose);
  gaitPose(next.stride, next.speed, nextPose);
  lerpPose(previousPose, nextPose, t, out.pose);
  return out;
}

/**
 * The time that a frame plays, in seconds, from two times in milliseconds. The browser gives the
 * first frame the time when it was asked for, which can lie seconds before the loop began; the game
 * then waits and does not run backwards.
 */
export function frameSeconds(now: number, previous: number, most: number): number {
  return Math.min(Math.max(0, now - previous) / 1000, most);
}

/** Splits frame time into whole fixed steps; after a stall, time beyond maxSteps is dropped. */
export function fixedSteps(
  rest: number,
  frameSeconds: number,
  maxSteps = 8,
): { steps: number; rest: number } {
  const total = rest + frameSeconds;
  const steps = Math.floor(total / STEP);
  if (steps > maxSteps) return { steps: maxSteps, rest: 0 };
  return { steps, rest: total - steps * STEP };
}
