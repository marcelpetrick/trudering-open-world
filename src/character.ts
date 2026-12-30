// SPDX-License-Identifier: GPL-3.0-or-later
// The player figure: a skinned, jointed figure posed from the gait (src/character/).
import { Group, type BufferGeometry } from "three";
import { applyPose } from "./character/ik";
import type { FigurePose } from "./character/pose";
import { createRig, type Rig } from "./character/rig";

/** The player figure: feet at y = 0, facing +z. */
export interface Character {
  group: Group;
  rig: Rig;
}

/** Builds the figure of about 1.75 m: one skinned mesh, one material. `body` is for other clothes. */
export function createCharacter(body?: BufferGeometry): Character {
  const rig = createRig(body);
  const group = new Group();
  group.add(rig.mesh);
  return { group, rig };
}

/** Puts the figure into the pose. */
export function poseCharacter(character: Character, pose: FigurePose, kneeSpread = 0): void {
  applyPose(character.rig, pose, kneeSpread);
}
