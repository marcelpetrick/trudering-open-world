// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-092: how the fawns and the wolves hold and move their parts. A pose is four numbers that can be
 * mixed (`Gait`), and `limbsOf` makes the angles for the shader (shader.ts) from them. A positive angle
 * brings what points up to the front, and what points down to the back.
 */
import { PIVOTS } from "./shape";

export type AnimalKind = "fawn" | "wolf";
export type Pose = "stand" | "graze" | "walk" | "run" | "look";

export interface Gait {
  /** Where it is in its step or bound (rad). */
  readonly phase: number;
  /** The widest turn of the legs (rad). */
  readonly swing: number;
  /** -1: the mouth at the ground, 0: as it stands, 1: head and ears up. */
  readonly head: number;
  /** The height of a bound (m); 0 for steps. */
  readonly lift: number;
}

/** Angles in rad. */
export interface Limbs {
  /** Front left, front right, hind left, hind right. */
  readonly legs: readonly [number, number, number, number];
  readonly neck: number;
  readonly head: number;
  /** How far each ear turns to the middle. */
  readonly ear: number;
  readonly tail: number;
  /** The whole animal: nose down, and metres above the ground. */
  readonly lean: number;
  readonly height: number;
}

/** The height of a bound of a fawn (m). For reduced motion, pass 0.1 to `gaitOf`. */
export const LEAP = 0.35;
/** From this height on, the legs move in pairs as in a full bound (m). */
const BOUND = 0.1;
/** How far the nose goes up and down in a bound (rad). */
const TIP = 0.12;

/** The run has a stride of its own (m), because then all feet are in the air for a while. */
const MOVES = {
  fawn: { walk: 0.38, run: 0.75, stride: 2.2, bounds: true },
  wolf: { walk: 0.4, run: 0.6, stride: 1.9, bounds: false },
} as const;
/** Turns of neck and head with the mouth down and with the head up, of the ears, and of the tail. */
const BENDS = {
  fawn: { down: [2.15, -0.85], up: [-0.35, 0.2], ear: 0.4, tail: 1.9 },
  wolf: { down: [0.9, 0.1], up: [-0.7, 0.6], ear: 0.1, tail: 0.6 },
} as const;

/** The numbers of a pose after `travelled` metres. `leap` is the height of a bound (m). */
export function gaitOf(kind: AnimalKind, pose: Pose, travelled: number, leap = LEAP): Gait {
  const { walk, run, stride, bounds } = MOVES[kind];
  const running = pose === "run";
  // As long as the two steps of a leg, so no foot slides over the ground.
  const length = running ? stride : 4 * PIVOTS[kind].hip * Math.sin(walk);
  return {
    phase: 2 * Math.PI * ((travelled / length) % 1),
    swing: running ? run : pose === "walk" ? walk : 0,
    head: pose === "graze" ? -1 : pose === "look" ? 1 : 0,
    lift: running && bounds ? leap : 0,
  };
}

export function limbsOf(kind: AnimalKind, { phase, swing, head, lift }: Gait): Limbs {
  const { down, up, ear, tail } = BENDS[kind];
  const [bend, share] = head < 0 ? [down, -head] : [up, head];
  /** 0: crosswise steps, 1: the front legs together and the hind legs together. */
  const pairs = Math.min(1, lift / BOUND);
  const step = swing * Math.sin(phase) * (1 - pairs);
  const bound = swing * Math.cos(phase) * pairs;
  const air = Math.abs(Math.sin(phase / 2)) * pairs;
  // All legs are turned as far as each other, and a turned leg is less high.
  const sink = PIVOTS[kind].hip * (1 - Math.cos(Math.abs(step) + Math.abs(bound)));
  return {
    legs: [step + bound, bound - step, -step - bound, step - bound],
    neck: bend[0] * share,
    head: bend[1] * share,
    ear: ear * Math.max(0, head),
    tail: tail * Math.min(1, swing / MOVES[kind].run) ** 2,
    lean: -TIP * pairs * Math.sin(phase),
    height: lift * Math.abs(Math.sin(phase / 2)) - sink * (1 - air),
  };
}
