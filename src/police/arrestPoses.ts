// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The poses of the arrest scene (REQ-061), as slapstick: swinging batons, a figure that covers its
 * head, staggers, sits down, shakes its head and gets up. Pure functions of a share or a time; each
 * writes into `out`. Index 1 of the arms is the right one, which holds the baton.
 */
import { createFigurePose, lerpPose, type FigurePose } from "../character/pose";

const TURN = 2 * Math.PI;
export const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};
/** The share of the time between two moments, from 0 to 1 and eased. */
const between = (t: number, from: number, to: number) => smooth((t - from) / (to - from));

function pose(change: (pose: FigurePose) => void): FigurePose {
  const made = createFigurePose();
  change(made);
  return made;
}
const feet = (made: FigurePose, wide: number, z: number, y = 0.08, pitch = 0) => {
  made.feet[0] = { x: wide, y, z, pitch, yaw: 0.2 };
  made.feet[1] = { x: -wide, y, z, pitch, yaw: -0.2 };
};

/** Bent low, as on the way through the door of a car. */
const CROUCH = pose((made) => {
  made.pelvis.y = 0.58;
  made.pelvis.z = -0.12;
  made.spine.pitch = 0.45;
  made.chest.pitch = 0.2;
  made.head.pitch = -0.35;
  made.arms = [
    { pitch: 0.7, roll: 0.25, elbow: 0.9 },
    { pitch: 0.5, roll: 0.25, elbow: 1 },
  ];
  feet(made, 0.13, 0);
});

/** Arms round the head, knees soft. */
const COVER = pose((made) => {
  made.pelvis.y = 0.8;
  made.pelvis.z = -0.06;
  made.spine.pitch = 0.3;
  made.chest.pitch = 0.18;
  made.head.pitch = 0.3;
  made.arms = [
    { pitch: 2.25, roll: 0.35, elbow: 2.1 },
    { pitch: 2.4, roll: 0.35, elbow: 1.95 },
  ];
  feet(made, 0.17, 0);
});

/** On the seat of the trousers, legs out, hands on the ground behind. */
const SIT = pose((made) => {
  made.pelvis.y = 0.12;
  made.pelvis.z = -0.3;
  made.pelvis.pitch = -0.22;
  made.spine.pitch = 0.12;
  made.chest.pitch = 0.1;
  made.arms = [
    { pitch: -0.75, roll: 0.35, elbow: 0.12 },
    { pitch: -0.75, roll: 0.35, elbow: 0.12 },
  ];
  feet(made, 0.21, 0.42, 0.075, 0.45);
});

/** Half way up: one hand on the knee. */
const RISE = pose((made) => {
  made.pelvis.y = 0.5;
  made.pelvis.z = -0.16;
  made.spine.pitch = 0.5;
  made.chest.pitch = 0.2;
  made.head.pitch = -0.2;
  made.arms = [
    { pitch: 0.75, roll: 0.15, elbow: 0.5 },
    { pitch: 0.2, roll: 0.45, elbow: 0.3 },
  ];
  feet(made, 0.15, 0);
});

/** Out of a vehicle (share 0 to 1), or into it backwards. */
export function doorPose(stand: FigurePose, share: number, out: FigurePose): FigurePose {
  return lerpPose(CROUCH, stand, smooth(share), out);
}

/** Both arms up to the hatch and the weight on the heels (REQ-095); `share` from 0 to 1. */
export function pullPose(stand: FigurePose, share: number, out: FigurePose): FigurePose {
  lerpPose(stand, stand, 0, out);
  for (const arm of out.arms) {
    arm.pitch += (2.6 - arm.pitch) * share;
    arm.elbow += (0.25 - arm.elbow) * share;
  }
  out.spine.pitch -= 0.25 * share;
  out.head.pitch -= 0.2 * share;
  return out;
}

/** Out of the hatch by the hands: the arms point ahead on the way, and are down at the end. */
export function pulledPose(stand: FigurePose, share: number, out: FigurePose): FigurePose {
  doorPose(stand, share, out);
  const ahead = Math.sin(Math.PI * smooth(share));
  for (const arm of out.arms) {
    arm.pitch += (1.5 - arm.pitch) * ahead;
    arm.elbow += (0.15 - arm.elbow) * ahead;
  }
  return out;
}

/** One swing of the baton: up until UP, down on the player at HIT, and back. Shares of the swing. */
const UP = 0.42;
export const HIT = 0.6;

/** An officer who swings: `share` from 0 to 1 is one swing. */
export function swingPose(stand: FigurePose, share: number, out: FigurePose): FigurePose {
  lerpPose(stand, stand, 0, out);
  const up = between(share, 0, UP) * (1 - between(share, UP, HIT));
  const down = between(share, UP, HIT) * (1 - between(share, HIT + 0.1, 1));
  const [left, right] = out.arms;
  right.pitch = 0.45 + 2.2 * up + 0.4 * down;
  right.elbow = 0.6 + 0.75 * up - 0.45 * down;
  right.roll = 0.18 + 0.2 * up;
  left.pitch = 0.5 - 0.5 * up + 0.2 * down;
  left.elbow = 1.1;
  left.roll = 0.3 + 0.25 * up;
  out.chest.yaw = -0.4 * up + 0.35 * down;
  out.chest.pitch = -0.16 * up + 0.24 * down;
  out.spine.pitch = -0.06 * up + 0.2 * down;
  out.head.pitch = -0.1 * down;
  // The heels leave the ground with the swing, and the knees give way with the hit.
  out.pelvis.y += 0.025 * up - 0.05 * down;
  return out;
}

/** The figure under the batons at `seconds`; `fall` from 0 to 1 sits it down. */
export function staggerPose(
  stand: FigurePose,
  seconds: number,
  fall: number,
  out: FigurePose,
): FigurePose {
  lerpPose(stand, COVER, between(seconds, 0, 0.3), out);
  const reel = Math.sin(seconds * TURN * 1.1);
  const wobble = Math.sin(seconds * TURN * 1.7 + 1);
  out.pelvis.x += 0.09 * reel;
  out.pelvis.roll += 0.13 * reel;
  out.pelvis.yaw += 0.25 * wobble;
  out.chest.roll -= 0.12 * reel;
  out.head.roll += 0.2 * wobble;
  // The feet hop in turn.
  out.feet[0].y += 0.1 * Math.max(0, reel);
  out.feet[1].y += 0.1 * Math.max(0, -reel);
  return lerpPose(out, SIT, smooth(fall), out);
}

/** The figure on the ground shakes its head, `rise` from 0 to 1 gets it up. */
export function recoverPose(
  stand: FigurePose,
  seconds: number,
  rise: number,
  out: FigurePose,
): FigurePose {
  if (rise < 0.5) lerpPose(SIT, RISE, smooth(2 * rise), out);
  else lerpPose(RISE, stand, smooth(2 * rise - 1), out);
  const dizzy = 1 - smooth(rise);
  out.head.yaw += 0.55 * dizzy * Math.sin(seconds * TURN * 1.8);
  out.chest.roll += 0.07 * dizzy * Math.sin(seconds * TURN * 0.9);
  return out;
}
