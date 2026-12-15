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
}

export interface ArmPose {
  /** Forward swing of the upper arm. */
  pitch: number;
  /** Outward lift of the upper arm, away from the body. */
  roll: number;
  /** Elbow bend, forward. */
  elbow: number;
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

/** Blends a and b by t into out (each field: a, b, out). */
function blendInto<T extends object>(out: T, a: T, b: T, t: number, keys: readonly (keyof T)[]) {
  for (const key of keys) {
    (out[key] as number) = (a[key] as number) * (1 - t) + (b[key] as number) * t;
  }
}

const TURN = ["pitch", "yaw", "roll"] as const;
const PELVIS = ["x", "y", "z", "pitch", "yaw", "roll"] as const;
const ARM = ["pitch", "roll", "elbow"] as const;
const FOOT = ["x", "y", "z", "pitch", "yaw"] as const;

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
/** Allocates the storage for one pose. */
export function createFigurePose(): FigurePose {
  const turn = (): Turn => ({ pitch: 0, yaw: 0, roll: 0 });
  const arm = (): ArmPose => ({ pitch: 0, roll: 0, elbow: 0 });
  const foot = (): FootPose => ({ x: 0, y: 0, z: 0, pitch: 0, yaw: 0 });
  return {
    pelvis: { x: 0, y: 0, z: 0, ...turn() },
    spine: turn(),
    chest: turn(),
    head: turn(),
    arms: [arm(), arm()],
    feet: [foot(), foot()],
  };
}
