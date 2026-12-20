// SPDX-License-Identifier: GPL-3.0-or-later
// Sizes of the player figure (an adult of about 1.76 m) and the order of its bones.

/** Thigh and shin length in metres. */
export const THIGH = 0.43;
export const SHIN = 0.43;
/** Height of the ankle joint above the sole. */
export const ANKLE_HEIGHT = 0.08;
/** Hip joint height in the bind pose (straight legs). */
export const HIP_HEIGHT = ANKLE_HEIGHT + THIGH + SHIN;
/** Hip joints sit this far left and right of the pelvis centre. */
export const HIP_HALF_WIDTH = 0.1;
/** Heel contact point behind the ankle, and ball of the foot (the toe joint) ahead of it. */
export const HEEL_BACK = 0.06;
export const BALL_AHEAD = 0.13;
/** Toe tip ahead of the ankle. */
export const TOE_AHEAD = 0.19;
export const SPINE_UP = 0.1;
export const CHEST_UP = 0.2;
/** Neck base above the chest bone, and the head joint (top of the neck) above the neck base. */
export const NECK_UP = 0.21;
export const HEAD_UP = 0.13;
/** Shoulder joints above the chest bone and out from the middle. */
export const SHOULDER_UP = 0.18;
export const SHOULDER_OUT = 0.185;
/** Collarbone root out from the middle. */
export const CLAVICLE_OUT = 0.03;
export const UPPER_ARM = 0.29;
export const FOREARM = 0.255;
/** Wrist to finger tips. */
export const HAND = 0.19;

/** +1 for the left side (+x), -1 for the right side (-x); index 0 is left. */
export const SIDES = [1, -1] as const;

/** Bone indices of the skeleton, in its order. */
export const BONES = {
  pelvis: 0,
  spine: 1,
  chest: 2,
  neck: 3,
  head: 4,
  /** Per side, index 0 is left: collarbone, upper arm, forearm, hand. */
  arm: [
    { clavicle: 5, upper: 6, fore: 7, hand: 8 },
    { clavicle: 9, upper: 10, fore: 11, hand: 12 },
  ],
  /** Per side: thigh, shin, foot, toe. */
  leg: [
    { thigh: 13, shin: 14, foot: 15, toe: 16 },
    { thigh: 17, shin: 18, foot: 19, toe: 20 },
  ],
} as const;

/** Bind-pose heights of the joints (feet at y = 0, legs straight, arms hanging). */
export const JOINT_Y = {
  pelvis: HIP_HEIGHT,
  spine: HIP_HEIGHT + SPINE_UP,
  chest: HIP_HEIGHT + SPINE_UP + CHEST_UP,
  neck: HIP_HEIGHT + SPINE_UP + CHEST_UP + NECK_UP,
  head: HIP_HEIGHT + SPINE_UP + CHEST_UP + NECK_UP + HEAD_UP,
  shoulder: HIP_HEIGHT + SPINE_UP + CHEST_UP + SHOULDER_UP,
  elbow: HIP_HEIGHT + SPINE_UP + CHEST_UP + SHOULDER_UP - UPPER_ARM,
  wrist: HIP_HEIGHT + SPINE_UP + CHEST_UP + SHOULDER_UP - UPPER_ARM - FOREARM,
  knee: ANKLE_HEIGHT + SHIN,
  ankle: ANKLE_HEIGHT,
} as const;
