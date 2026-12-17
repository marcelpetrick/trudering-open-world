// SPDX-License-Identifier: GPL-3.0-or-later
// The player figure: a skinned, jointed figure posed from the gait (src/character/).
import { Group } from "three";
import { applyPose } from "./character/ik";
import type { FigurePose } from "./character/pose";
import { createRig, type Rig } from "./character/rig";

/** The player figure: feet at y = 0, facing +z. */
export interface Character {
  group: Group;
  rig: Rig;
}

/** Builds the figure of about 1.75 m: one skinned mesh, one material. */
export function createCharacter(): Character {
  const rig = createRig();
  const group = new Group();
  group.add(rig.mesh);
  return { group, rig };
}

/** Puts the figure into the pose. */
export function poseCharacter(character: Character, pose: FigurePose, kneeSpread = 0): void {
  applyPose(character.rig, pose, kneeSpread);
}
