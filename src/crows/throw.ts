// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: the throw of the figure: the right hand goes into the pocket, swings back and throws a
 * handful of peanuts from below. The legs go on with what they do. Pure.
 */
import { lerpPose, type ArmPose, type FigurePose } from "../character/pose";
import type { Hand } from "./peanuts";

/** How long a throw lasts, and when the hand opens (s). */
export const THROW = { time: 1.1, opens: 0.62 } as const;
/** Where the hand is when it opens: ahead of the figure, to its right and above the ground (m). */
const OPEN = { ahead: 0.5, right: 0.2, up: 1.15 } as const;

/** The right arm at a time of the throw; undefined is the arm of the gait. */
type Key = readonly [at: number, arm: ArmPose | undefined, twist: number];
const KEYS: readonly Key[] = [
  [0, undefined, 0],
  [0.2, { pitch: -0.25, roll: 0.14, elbow: 1.15, wrist: 0.2 }, -0.08],
  [0.42, { pitch: -0.75, roll: 0.16, elbow: 0.3, wrist: -0.3 }, -0.24],
  [THROW.opens, { pitch: 1.15, roll: 0.1, elbow: 0.35, wrist: 0.35 }, 0.2],
  [0.78, { pitch: 1.55, roll: 0.12, elbow: 0.25, wrist: -0.35 }, 0.24],
  [THROW.time, undefined, 0],
];

/** Slow at both ends. */
const ease = (t: number) => t * t * (3 - 2 * t);

/** The pose `base` with the throwing arm, `at` seconds after the throw began. */
export function throwPose(base: FigurePose, at: number, out: FigurePose): FigurePose {
  lerpPose(base, base, 0, out);
  const next = KEYS.findIndex(([time]) => time > at);
  if (next < 1) return out;
  const [from, a, twistA] = KEYS[next - 1] as Key;
  const [to, b, twistB] = KEYS[next] as Key;
  const share = ease((at - from) / (to - from));
  const [, own] = base.arms;
  const [, arm] = out.arms;
  for (const joint of ["pitch", "roll", "elbow", "wrist"] as const) {
    const [start, end] = [a ?? own, b ?? own].map((one) => one[joint] ?? 0) as [number, number];
    arm[joint] = start + (end - start) * share;
  }
  const twist = twistA + (twistB - twistA) * share;
  out.chest.yaw += twist;
  // The eyes stay on the crows.
  out.head.yaw -= twist;
  return out;
}

/** The open hand of a figure that stands at a place and looks along `heading` (0 faces +z). */
export function openHand(figure: Hand): Hand {
  const [s, c] = [Math.sin(figure.heading), Math.cos(figure.heading)];
  return {
    x: figure.x + s * OPEN.ahead - c * OPEN.right,
    y: figure.y + OPEN.up,
    z: figure.z + c * OPEN.ahead + s * OPEN.right,
    heading: figure.heading,
  };
}
