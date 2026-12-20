// SPDX-License-Identifier: GPL-3.0-or-later
// Puts a FigurePose on the bones. The legs use two-bone inverse kinematics, so each ankle
// lands exactly on its target and each knee bends forward. Every frame reuses the scratch
// objects below, so posing allocates nothing.
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { FigurePose } from "./pose";
import { SHIN, SIDES, THIGH, type Rig } from "./rig";

export interface LegSolution {
  /** Turns of the thigh and the shin in the figure frame. */
  thigh: Quaternion;
  shin: Quaternion;
  /** False when the target was out of reach and the leg is stretched towards it. */
  reached: boolean;
}

/** Longest hip-to-ankle distance the solver uses; a fully straight knee cannot bend. */
export const MAX_REACH = 0.9999 * (THIGH + SHIN);
/** Below this hip-to-ankle distance (m) the leg has no direction: it points straight down. */
const NO_DIRECTION = 1e-6;

const along = new Vector3();
const bend = new Vector3();
const thighDir = new Vector3();
const shinDir = new Vector3();
const knee = new Vector3();
const lateral = new Vector3();
const axisY = new Vector3();
const axisZ = new Vector3();
const basis = new Matrix4();

/** Sets out to the bone turn whose -y axis points along direction and whose x axis is lateral. */
function segment(direction: Vector3, side: Vector3, out: Quaternion): Quaternion {
  axisY.copy(direction).negate();
  axisZ.crossVectors(side, axisY);
  return out.setFromRotationMatrix(basis.makeBasis(side, axisY, axisZ));
}

/**
 * Two-bone leg from hip to ankle; the knee bends towards the pole (figure frame).
 * The pole must not point along the leg: the figure keeps it horizontal and the ankle below the hip.
 * The result goes into out when given.
 */
export function solveLeg(
  hip: Vector3,
  ankle: Vector3,
  pole: Vector3,
  out: LegSolution = { thigh: new Quaternion(), shin: new Quaternion(), reached: true },
): LegSolution {
  along.copy(ankle).sub(hip);
  const distance = along.length();
  if (distance < NO_DIRECTION) along.set(0, -1, 0);
  else along.divideScalar(distance);
  const reach = Math.min(Math.max(distance, Math.abs(THIGH - SHIN) + 1e-6), MAX_REACH);
  bend.copy(pole).addScaledVector(along, -pole.dot(along)).normalize();
  const cosHip = (THIGH * THIGH + reach * reach - SHIN * SHIN) / (2 * THIGH * reach);
  const hipAngle = Math.acos(cosHip);
  thighDir.copy(along).multiplyScalar(Math.cos(hipAngle)).addScaledVector(bend, Math.sin(hipAngle));
  knee.copy(hip).addScaledVector(thighDir, THIGH);
  shinDir.copy(hip).addScaledVector(along, reach).sub(knee).divideScalar(SHIN);
  lateral.copy(along).negate().cross(bend).normalize();
  segment(thighDir, lateral, out.thigh);
  segment(shinDir, lateral, out.shin);
  out.reached = distance <= MAX_REACH;
  return out;
}

const euler = new Euler(0, 0, 0, "YXZ");

/** Turn of a foot in the figure frame: yaw, then toe up by pitch. The result goes into out. */
export function footTurn(pitch: number, yaw: number, out = new Quaternion()): Quaternion {
  return out.setFromEuler(euler.set(-pitch, yaw, 0, "YXZ"));
}

const inversePelvis = new Quaternion();
const footQuaternion = new Quaternion();
const hip = new Vector3();
const target = new Vector3();
const pole = new Vector3();
const solution: LegSolution = { thigh: new Quaternion(), shin: new Quaternion(), reached: true };
const LEG_INDICES = [0, 1] as const;

/** Share of the head turn taken by the neck; the head joint takes the rest. */
export const NECK_SHARE = 0.4;
/** The collarbone turns the shoulder forward by this share of the arm swing, and lifts it by this share of the arm's outward lift beyond CLAVICLE_REST. */
const CLAVICLE_SWING = 0.12;
const CLAVICLE_LIFT = 0.3;
const CLAVICLE_REST = 0.15;
/** A relaxed wrist is bent this far towards the palm (rad). */
export const WRIST_REST = 0.12;

/** Sets every bone of the rig to the pose. */
export function applyPose(rig: Rig, pose: FigurePose, kneeSpread = 0): void {
  const { pelvis, spine, chest, head } = pose;
  rig.pelvis.position.set(pelvis.x, pelvis.y, pelvis.z);
  rig.pelvis.rotation.set(pelvis.pitch, pelvis.yaw, pelvis.roll);
  rig.spine.rotation.set(spine.pitch, spine.yaw, spine.roll);
  rig.chest.rotation.set(chest.pitch, chest.yaw, chest.roll);
  const neck = NECK_SHARE;
  rig.neck.rotation.set(head.pitch * neck, head.yaw * neck, head.roll * neck);
  rig.head.rotation.set(head.pitch * (1 - neck), head.yaw * (1 - neck), head.roll * (1 - neck));
  const pelvisTurn = rig.pelvis.quaternion;
  inversePelvis.copy(pelvisTurn).invert();
  for (const i of LEG_INDICES) {
    const arm = pose.arms[i];
    const armBones = rig.arms[i];
    const side = SIDES[i];
    const lift = Math.max(0, arm.roll - CLAVICLE_REST) * CLAVICLE_LIFT;
    armBones.clavicle.rotation.set(0, -side * CLAVICLE_SWING * arm.pitch, side * lift);
    armBones.upper.rotation.set(-arm.pitch, 0, side * (arm.roll - lift));
    armBones.fore.rotation.set(-arm.elbow, 0, 0);
    armBones.hand.rotation.set(0, 0, -side * (WRIST_REST + (arm.wrist ?? 0)));

    const foot = pose.feet[i];
    const leg = rig.legs[i];
    hip.copy(leg.thigh.position).applyQuaternion(pelvisTurn).add(rig.pelvis.position);
    const kneeYaw = (foot.yaw / 2) * (1 - kneeSpread) + SIDES[i] * 1.62 * kneeSpread;
    pole.set(Math.sin(kneeYaw), 0.16 * kneeSpread, Math.cos(kneeYaw));
    solveLeg(hip, target.set(foot.x, foot.y, foot.z), pole, solution);
    leg.thigh.quaternion.copy(inversePelvis).multiply(solution.thigh);
    leg.shin.quaternion.copy(solution.thigh).invert().multiply(solution.shin);
    leg.foot.quaternion
      .copy(solution.shin)
      .invert()
      .multiply(footTurn(foot.pitch, foot.yaw, footQuaternion));
    leg.toe.rotation.set(-(foot.toe ?? 0), 0, 0);
  }
}
