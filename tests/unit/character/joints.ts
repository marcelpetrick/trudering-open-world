// SPDX-License-Identifier: GPL-3.0-or-later
// Joint angles and body points of the posed figure, measured on the skinned skeleton.
import { Quaternion, Vector3, type Bone } from "three";
import type { Character } from "../../../src/character";
import { ANKLE_HEIGHT, BALL_AHEAD, TOE_AHEAD } from "../../../src/character/rig";

export interface Joints {
  /** Knee and elbow flexion (rad), 0 when straight; index 0 is the left side. */
  knee: [number, number];
  elbow: [number, number];
  /** Thigh and upper arm angle forward of straight down, in the body's own frame (rad). */
  hip: [number, number];
  shoulder: [number, number];
  /** World height of the toe tips (m). */
  toeTip: [number, number];
  /** Wrist of each hand along the body's forward axis, from the pelvis (m). */
  handAhead: [number, number];
  /** Net yaw of the pelvis and the chest against the heading, and world pitch and roll of the head (rad). */
  pelvisYaw: number;
  chestYaw: number;
  headPitch: number;
  headRoll: number;
  /** Height of each hip joint above the ground of the body (m). */
  hipHeight: [number, number];
  /** Pelvis centre across the body (m), positive to the left. */
  pelvisSide: number;
}

const down = new Vector3(0, -1, 0);
const scratch = new Quaternion();
const a = new Vector3();
const b = new Vector3();

function direction(bone: Bone, out: Vector3) {
  return out.copy(down).applyQuaternion(bone.getWorldQuaternion(scratch));
}

function flexion(upper: Bone, lower: Bone) {
  direction(upper, a);
  direction(lower, b);
  return Math.acos(Math.min(1, Math.max(-1, a.dot(b))));
}

/** Angle of a bone forward of straight down, in the figure group's frame. */
function forward(character: Character, bone: Bone) {
  const dir = direction(bone, new Vector3()).applyQuaternion(
    character.group.getWorldQuaternion(new Quaternion()).invert(),
  );
  return Math.atan2(dir.z, -dir.y);
}

function yawOf(bone: Bone, heading: number) {
  const look = new Vector3(0, 0, 1).applyQuaternion(bone.getWorldQuaternion(new Quaternion()));
  let yaw = Math.atan2(look.x, look.z) - heading;
  while (yaw > Math.PI) yaw -= 2 * Math.PI;
  while (yaw < -Math.PI) yaw += 2 * Math.PI;
  return yaw;
}

/** Toe tip of foot i in world space: on the toe bone when the rig has one. */
export function toeTip(character: Character, i: 0 | 1) {
  const leg = character.rig.legs[i] as { foot: Bone; toe?: Bone };
  if (leg.toe) return leg.toe.localToWorld(new Vector3(0, 0, TOE_AHEAD - BALL_AHEAD));
  return leg.foot.localToWorld(new Vector3(0, -ANKLE_HEIGHT, TOE_AHEAD));
}

/** Measures the posed figure; the group must be placed and its matrices updated. */
export function measureJoints(character: Character, groundY = character.group.position.y): Joints {
  const { rig, group } = character;
  const heading = group.rotation.y;
  const local = (point: Vector3) => group.worldToLocal(point.clone());
  const pelvis = local(rig.pelvis.getWorldPosition(new Vector3()));
  const sides = [0, 1] as const;
  const headLook = new Vector3(0, 0, 1).applyQuaternion(
    rig.head.getWorldQuaternion(new Quaternion()),
  );
  const headSide = new Vector3(1, 0, 0).applyQuaternion(
    rig.head.getWorldQuaternion(new Quaternion()),
  );
  return {
    knee: sides.map((i) => flexion(rig.legs[i].thigh, rig.legs[i].shin)) as [number, number],
    elbow: sides.map((i) => flexion(rig.arms[i].upper, rig.arms[i].fore)) as [number, number],
    hip: sides.map((i) => forward(character, rig.legs[i].thigh)) as [number, number],
    shoulder: sides.map((i) => forward(character, rig.arms[i].upper)) as [number, number],
    toeTip: sides.map((i) => toeTip(character, i).y) as [number, number],
    handAhead: sides.map(
      (i) => local(rig.arms[i].fore.localToWorld(new Vector3(0, -0.26, 0))).z - pelvis.z,
    ) as [number, number],
    pelvisYaw: yawOf(rig.pelvis, heading),
    chestYaw: yawOf(rig.chest, heading),
    headPitch: Math.asin(-Math.max(-1, Math.min(1, headLook.y))),
    headRoll: Math.asin(Math.max(-1, Math.min(1, headSide.y))),
    hipHeight: sides.map((i) => rig.legs[i].thigh.getWorldPosition(new Vector3()).y - groundY) as [
      number,
      number,
    ],
    pelvisSide: pelvis.x,
  };
}
