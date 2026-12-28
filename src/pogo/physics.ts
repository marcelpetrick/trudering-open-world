// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The pogo stick (REQ-047): the figure bounces on a spring all the time. Holding Space fills a
 * charge for a big jump; W A S D steer, with less grip in the air. Pure: one fixed 60 Hz step
 * at a time, with the walker's collision and ground height.
 */
import {
  RUN_SPEED,
  STEP,
  WALK_SPEED,
  desiredVelocity,
  type MoveInput,
  type WalkerWorld,
} from "../game/walker";

/** Gravity in m/s². */
export const GRAVITY = 9.81;
/** Height of the small hop and of the fully charged jump, in metres. */
export const HOP_HEIGHT = 0.5;
export const BIG_HEIGHT = 2.5;
/** Seconds of held Space for a full charge. */
export const CHARGE_SECONDS = 0.5;
/** Ticks the spring stays on the ground between two jumps (0.1 s). */
export const CONTACT_TICKS = 6;
/** Ground speed on the stick, and with Shift, in m/s. 5.6 m/s carries a big jump 8 m. */
export const POGO_SPEED = 2.5;
export const POGO_RUN_SPEED = 5.6;
/** The velocity follows the steering with these rates (1/s): weaker in the air. */
export const AIR_CONTROL = 1.5;
export const GROUND_CONTROL = 8;
/** The rounding of a speed (m/s). */
const PUT = 1e-6;
/** Rate (1/s) at which the figure turns to the steering direction. */
const TURN_RATE = 10;

/** The world of the walker, which also asks how high the tip is above the ground there (m) (CR-09). */
export interface PogoWorld extends WalkerWorld {
  resolve(
    prevX: number,
    prevZ: number,
    x: number,
    z: number,
    above?: number,
  ): { x: number; z: number };
}

export interface PogoInput extends MoveInput {
  /** Space or the touch Jump button is held. */
  jump: boolean;
}

export interface PogoState {
  x: number;
  /** World height of the rubber tip of the stick. */
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Facing direction in radians; 0 faces +z. */
  heading: number;
  airborne: boolean;
  /** Ticks since the tip touched the ground; 0 in the air. */
  contact: number;
  /** Charge of the big jump, 0 to 1. */
  charge: number;
  /** Takeoffs since mounting; each one is a boing. */
  bounces: number;
  /** Planned height of the last takeoff, in metres. */
  lastJump: number;
}

/** Where the walker stands and how it moves when it gets on the stick. */
export type Mount = Pick<PogoState, "x" | "z" | "heading" | "vx" | "vz">;

/** The drawn stick between two ticks; spring is its compression, 0 to 1. */
export interface PogoFrame {
  x: number;
  y: number;
  z: number;
  heading: number;
  spring: number;
}

const unit = (value: number) => Math.min(1, Math.max(0, value));

/** Jump height for a charge: the hop at 0, the big jump at 1. */
export function jumpHeight(charge: number): number {
  return HOP_HEIGHT + (BIG_HEIGHT - HOP_HEIGHT) * unit(charge);
}

/** Upward speed whose ballistic arc peaks at the height. */
export function takeoffSpeed(height: number): number {
  return Math.sqrt(2 * GRAVITY * height);
}

/** Held: the charge fills in CHARGE_SECONDS and stays full. Released: it is gone. */
export function stepCharge(charge: number, held: boolean, seconds: number): number {
  return held ? Math.min(1, charge + seconds / CHARGE_SECONDS) : 0;
}

/** Ground velocity the steering asks for, relative to the camera yaw. */
export function pogoVelocity(input: MoveInput, yaw: number): { x: number; z: number } {
  const walking = desiredVelocity(input, yaw);
  const scale = input.run ? POGO_RUN_SPEED / RUN_SPEED : POGO_SPEED / WALK_SPEED;
  return { x: walking.x * scale, z: walking.z * scale };
}

export function mountPogo(walker: Mount, world: WalkerWorld): PogoState {
  return {
    x: walker.x,
    y: world.heightAt(walker.x, walker.z),
    z: walker.z,
    vx: walker.vx,
    vy: 0,
    vz: walker.vz,
    heading: walker.heading,
    airborne: false,
    contact: 0,
    charge: 0,
    bounces: 0,
    lastJump: 0,
  };
}

/** Angle from a to b in (-π, π]. */
function turnAngle(a: number, b: number): number {
  const turn = (b - a) % (2 * Math.PI);
  if (turn > Math.PI) return turn - 2 * Math.PI;
  if (turn <= -Math.PI) return turn + 2 * Math.PI;
  return turn;
}

/**
 * One fixed step: charge, steer, move against the walls, then either the spring contact
 * (and the takeoff after CONTACT_TICKS) or the ballistic flight down to the ground.
 */
export function stepPogo(
  state: PogoState,
  input: PogoInput,
  yaw: number,
  world: PogoWorld,
): PogoState {
  const charge = stepCharge(state.charge, input.jump, STEP);
  const target = pogoVelocity(input, yaw);
  const blend = 1 - Math.exp(-(state.airborne ? AIR_CONTROL : GROUND_CONTROL) * STEP);
  const wantX = state.vx + (target.x - state.vx) * blend;
  const wantZ = state.vz + (target.z - state.vz) * blend;
  const rise = state.airborne ? state.vy * STEP - 0.5 * GRAVITY * STEP * STEP : 0;
  // CR-09: the tip clears a fence that is lower than the whole step.
  const above = state.y + Math.min(0, rise) - world.heightAt(state.x, state.z);
  const [toX, toZ] = [state.x + wantX * STEP, state.z + wantZ * STEP];
  const { x, z } = world.resolve(state.x, state.z, toX, toZ, above);
  const [vx, vz] = [(x - state.x) / STEP, (z - state.z) / STEP];
  // Whoever is put beside a fence or a car does not fly on with the speed of that way.
  const isPut = Math.hypot(vx, vz) > Math.hypot(wantX, wantZ) + PUT;
  const idle = target.x === 0 && target.z === 0;
  const turn = idle ? 0 : turnAngle(state.heading, Math.atan2(target.x, target.z));
  const moved = {
    ...state,
    x,
    z,
    vx: isPut ? wantX : vx,
    vz: isPut ? wantZ : vz,
    heading: state.heading + turn * (1 - Math.exp(-TURN_RATE * STEP)),
    charge,
  };
  const ground = world.heightAt(x, z);
  if (!state.airborne) {
    const contact = state.contact + 1;
    if (contact < CONTACT_TICKS) return { ...moved, y: ground, vy: 0, contact };
    const lastJump = jumpHeight(charge);
    return {
      ...moved,
      y: ground,
      vy: takeoffSpeed(lastJump),
      airborne: true,
      contact: 0,
      charge: 0,
      bounces: state.bounces + 1,
      lastJump,
    };
  }
  const vy = state.vy - GRAVITY * STEP;
  const y = state.y + rise;
  if (y > ground) return { ...moved, y, vy };
  // Climbing over a kerb or a rise: the tip rides up on it and flies on.
  if (vy > 0) return { ...moved, y: ground, vy };
  return { ...moved, y: ground, vy: 0, airborne: false, contact: 0 };
}

/** Compression of the spring, 0 to 1: it swells and eases off during the ground contact. */
export function springCompression(state: PogoState): number {
  return state.airborne ? 0 : Math.sin((Math.PI * state.contact) / CONTACT_TICKS);
}

/** The stick drawn between two ticks: t = rest / STEP. Pass out to reuse a frame. */
export function blendPogo(
  previous: PogoState,
  next: PogoState,
  t: number,
  out: PogoFrame = { x: 0, y: 0, z: 0, heading: 0, spring: 0 },
): PogoFrame {
  out.x = previous.x + (next.x - previous.x) * t;
  out.y = previous.y + (next.y - previous.y) * t;
  out.z = previous.z + (next.z - previous.z) * t;
  out.heading = previous.heading + turnAngle(previous.heading, next.heading) * t;
  const spring = springCompression(previous);
  out.spring = spring + (springCompression(next) - spring) * t;
  return out;
}
