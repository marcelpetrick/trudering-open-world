// SPDX-License-Identifier: GPL-3.0-or-later
// A pose of the figure as plain numbers, in the figure's own frame: feet on y = 0, facing +z.
// Angles are in radians. Pitch tips forward (+z), yaw turns left (towards +x), roll raises the
// left side and tips the top to the right.

export interface FootPose {
  /** Ankle joint position. */
  x: number;
  y: number;
  z: number;
  /** Toe up is positive. */
  pitch: number;
  yaw: number;
  /** Bend of the toes up at the ball of the foot (rad); 0 when left out. */
  toe?: number;
}

export interface ArmPose {
  /** Forward swing of the upper arm. */
  pitch: number;
  /** Outward lift of the upper arm, away from the body. */
  roll: number;
  /** Elbow bend, forward. */
  elbow: number;
  /** Bend of the wrist, palm towards the forearm (rad); 0 when left out. */
  wrist?: number;
}

export interface Turn {
  pitch: number;
  yaw: number;
  roll: number;
}

export interface FigurePose {
  /** Centre between the hip joints, and the turn of the whole body above the legs. */
  pelvis: Turn & { x: number; y: number; z: number };
  spine: Turn;
  chest: Turn;
  head: Turn;
  /** Index 0 is the left side. */
  arms: [ArmPose, ArmPose];
  feet: [FootPose, FootPose];
}

/** Blends a and b by t into out (each field: a, b, out); a field left out counts as 0. */
function blendInto<T extends object>(out: T, a: T, b: T, t: number, keys: readonly (keyof T)[]) {
  for (const key of keys) {
    (out[key] as number) =
      ((a[key] as number | undefined) ?? 0) * (1 - t) + ((b[key] as number | undefined) ?? 0) * t;
  }
}

const TURN = ["pitch", "yaw", "roll"] as const;
const PELVIS = ["x", "y", "z", "pitch", "yaw", "roll"] as const;
const ARM = ["pitch", "roll", "elbow", "wrist"] as const;
const FOOT = ["x", "y", "z", "pitch", "yaw", "toe"] as const;

/**
 * Blends two poses: t = 0 gives a, t = 1 gives b. The result goes into out when given, so a
 * render loop that keeps one pose allocates nothing.
 */
export function lerpPose(
  a: FigurePose,
  b: FigurePose,
  t: number,
  out = createFigurePose(),
): FigurePose {
  blendInto(out.pelvis, a.pelvis, b.pelvis, t, PELVIS);
  blendInto(out.spine, a.spine, b.spine, t, TURN);
  blendInto(out.chest, a.chest, b.chest, t, TURN);
  blendInto(out.head, a.head, b.head, t, TURN);
  blendInto(out.arms[0], a.arms[0], b.arms[0], t, ARM);
  blendInto(out.arms[1], a.arms[1], b.arms[1], t, ARM);
  blendInto(out.feet[0], a.feet[0], b.feet[0], t, FOOT);
  blendInto(out.feet[1], a.feet[1], b.feet[1], t, FOOT);
  return out;
}

/**
 * Moves a pose up by height (m): the pelvis and both feet, so a figure whose root stands at
 * another height still puts its feet on the same ground. Changes the pose and returns it.
 */
export function raisePose(pose: FigurePose, height: number): FigurePose {
  pose.pelvis.y += height;
  pose.feet[0].y += height;
  pose.feet[1].y += height;
  return pose;
}

/** Allocates the storage for one pose. */
export function createFigurePose(): FigurePose {
  const turn = (): Turn => ({ pitch: 0, yaw: 0, roll: 0 });
  const arm = (): ArmPose => ({ pitch: 0, roll: 0, elbow: 0, wrist: 0 });
  const foot = (): FootPose => ({ x: 0, y: 0, z: 0, pitch: 0, yaw: 0, toe: 0 });
  return {
    pelvis: { x: 0, y: 0, z: 0, ...turn() },
    spine: turn(),
    chest: turn(),
    head: turn(),
    arms: [arm(), arm()],
    feet: [foot(), foot()],
  };
}
