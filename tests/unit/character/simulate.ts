// SPDX-License-Identifier: GPL-3.0-or-later
// Drives the real walker and the posed figure step by step and records the soles in world space.
import { Vector3 } from "three";
import { createCharacter, poseCharacter, type Character } from "../../../src/character";
import { ANKLE_HEIGHT, BALL_AHEAD, HEEL_BACK } from "../../../src/character/rig";
import { measureJoints, toeTip, type Joints } from "./joints";
import {
  STEP,
  gaitSwing,
  spawnWalker,
  stepWalker,
  type MoveInput,
  type WalkerState,
  type WalkerWorld,
} from "../../../src/game/walker";

export const flat: WalkerWorld = { resolve: (_px, _pz, x, z) => ({ x, z }), heightAt: () => 0 };
export const IDLE: MoveInput = { forward: 0, strafe: 0, run: false };
export const WALK_KEYS: MoveInput = { forward: 1, strafe: 0, run: false };
export const RUN_KEYS: MoveInput = { forward: 1, strafe: 0, run: true };

export interface Sample {
  time: number;
  state: WalkerState;
  /** World ankle joints, and heel and ball points of the left and right sole. */
  ankle: [Vector3, Vector3];
  heel: [Vector3, Vector3];
  ball: [Vector3, Vector3];
  /** Toe tips in world space. */
  toe: [Vector3, Vector3];
  /** Joint angles of the posed figure. */
  joints: Joints;
}

export interface Leg {
  input: MoveInput;
  seconds: number;
  /** Camera yaw in radians, or a function of the time within the leg. */
  yaw?: number | ((t: number) => number);
}

export function sole(character: Character, i: 0 | 1, ahead: number) {
  return character.rig.legs[i].foot.localToWorld(new Vector3(0, -ANKLE_HEIGHT, ahead));
}

export function ankle(character: Character, i: 0 | 1) {
  return character.rig.legs[i].foot.getWorldPosition(new Vector3());
}

/** Height the figure stands on: the gait's smoothed ground when it keeps one. */
export function figureY(state: WalkerState) {
  return (state.stride as { base?: number }).base ?? state.y;
}

export function placeFigure(character: Character, state: WalkerState) {
  character.group.position.set(state.x, figureY(state), state.z);
  character.group.rotation.y = state.heading;
  poseCharacter(character, gaitSwing(state.stride, state.speed));
  character.group.updateMatrixWorld(true);
}

/** Runs the legs one after another at 60 Hz and samples the figure after every step. */
export function simulate(legs: Leg[], world = flat, startZ = 0) {
  const character = createCharacter();
  let state = spawnWalker(0, startZ, 0, world);
  const samples: Sample[] = [];
  let time = 0;
  for (const leg of legs) {
    const steps = Math.round(leg.seconds / STEP);
    for (let i = 0; i < steps; i++) {
      const yaw = typeof leg.yaw === "function" ? leg.yaw(i * STEP) : (leg.yaw ?? 0);
      state = stepWalker(state, leg.input, yaw, world);
      time += STEP;
      placeFigure(character, state);
      samples.push({
        time,
        state,
        ankle: [ankle(character, 0), ankle(character, 1)],
        heel: [sole(character, 0, -HEEL_BACK), sole(character, 1, -HEEL_BACK)],
        ball: [sole(character, 0, BALL_AHEAD), sole(character, 1, BALL_AHEAD)],
        toe: [toeTip(character, 0), toeTip(character, 1)],
        joints: measureJoints(character, state.y),
      });
    }
  }
  return { character, samples };
}

/** A sole point counts as on the ground below this height (m). */
export const GROUND = 0.002;

/**
 * Ground contacts of one sole point after from seconds: for each stretch of samples on the
 * ground, its start time and the largest horizontal drift from where it touched.
 */
export function contacts(samples: Sample[], point: "heel" | "ball", i: 0 | 1, from: number) {
  const found: { start: number; slide: number }[] = [];
  let first: Vector3 | undefined;
  for (const sample of samples) {
    const p = sample[point][i];
    if (sample.time < from || p.y > GROUND) {
      first = undefined;
      continue;
    }
    if (!first) {
      first = p;
      found.push({ start: sample.time, slide: 0 });
    }
    const last = found[found.length - 1] as { slide: number };
    last.slide = Math.max(last.slide, Math.hypot(p.x - first.x, p.z - first.z));
  }
  return found;
}

/** Largest slide of any heel or ball contact after from seconds (m). */
export function worstSlide(samples: Sample[], from: number) {
  let worst = 0;
  for (const point of ["heel", "ball"] as const) {
    for (const i of [0, 1] as const) {
      for (const contact of contacts(samples, point, i, from))
        worst = Math.max(worst, contact.slide);
    }
  }
  return worst;
}

/** Touchdowns per second of both feet between two times: a foot lands when a sole point meets the ground. */
export function cadence(samples: Sample[], from: number, to: number) {
  let steps = 0;
  for (const i of [0, 1] as const) {
    let down = true;
    for (const sample of samples) {
      const now = sample.heel[i].y <= GROUND || sample.ball[i].y <= GROUND;
      if (now && !down && sample.time >= from && sample.time < to) steps += 1;
      down = now;
    }
  }
  return steps / (to - from);
}
