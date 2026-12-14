// SPDX-License-Identifier: GPL-3.0-or-later
/** Movement request from the keys: forward and strafe are -1, 0 or 1. */
export interface MoveInput {
  forward: number;
  strafe: number;
  run: boolean;
}

/** What the walker needs from the world: collision response and ground height. */
export interface WalkerWorld {
  resolve(prevX: number, prevZ: number, x: number, z: number): { x: number; z: number };
  heightAt(x: number, z: number): number;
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
  /** Gait phase in radians; one full cycle is two steps. */
  stride: number;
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
/** Fastest turn of the body in rad/s. */
const TURN_RATE = 10;
/** Metres per full gait cycle. */
const STRIDE_LENGTH = 1.5;
const WALK_SWING = 0.5;
const RUN_SWING = 0.3;

/** World velocity requested by the input, relative to the camera yaw. */
export function desiredVelocity(input: MoveInput, yaw: number): { x: number; z: number } {
  const length = Math.hypot(input.forward, input.strafe);
  if (length === 0) return { x: 0, z: 0 };
  const speed = (input.run ? RUN_SPEED : WALK_SPEED) / length;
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
  return { x, y: world.heightAt(x, z), z, heading, vx: 0, vz: 0, speed: 0, stride: 0 };
}

/** Angle from a to b in (-π, π]. */
function turnAngle(a: number, b: number) {
  const turn = (b - a) % (2 * Math.PI);
  if (turn > Math.PI) return turn - 2 * Math.PI;
  if (turn <= -Math.PI) return turn + 2 * Math.PI;
  return turn;
}

/** One fixed 60 Hz step: accelerate, move, collide, snap to the ground, turn. */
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

  let heading = state.heading;
  if (!idle) {
    const turn = turnAngle(heading, Math.atan2(target.x, target.z));
    heading += Math.max(-TURN_RATE * STEP, Math.min(TURN_RATE * STEP, turn));
  }
  return {
    x,
    y: world.heightAt(x, z),
    z,
    heading,
    vx: (x - state.x) / STEP,
    vz: (z - state.z) / STEP,
    speed: moved / STEP,
    stride: state.stride + (moved * 2 * Math.PI) / STRIDE_LENGTH,
  };
}

/** Leg swing angle in radians for the gait phase and speed: 0.5 when walking, up to 0.8 when running. */
export function gaitSwing(stride: number, speed: number): number {
  const walk = Math.min(speed / WALK_SPEED, 1) * WALK_SWING;
  const run = Math.min(Math.max((speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED), 0), 1) * RUN_SWING;
  return Math.sin(stride) * (walk + run);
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
