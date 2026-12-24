// SPDX-License-Identifier: GPL-3.0-or-later
// The player figure: one smooth skinned mesh on a 21-bone skeleton. The mesh is made in code
// (src/character/body.ts); every vertex follows up to two bones, so the skin bends over the
// joints, and the whole figure is one draw call with one material.
import {
  Bone,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  type BufferGeometry,
  type Material,
} from "three";
import { buildBody } from "./body";
import {
  ANKLE_HEIGHT,
  BALL_AHEAD,
  CHEST_UP,
  CLAVICLE_OUT,
  FOREARM,
  HEAD_UP,
  HIP_HALF_WIDTH,
  HIP_HEIGHT,
  NECK_UP,
  SHIN,
  SHOULDER_OUT,
  SHOULDER_UP,
  SIDES,
  SPINE_UP,
  THIGH,
  UPPER_ARM,
} from "./dimensions";

export * from "./dimensions";

export interface LegBones {
  thigh: Bone;
  shin: Bone;
  foot: Bone;
  toe: Bone;
}

export interface ArmBones {
  clavicle: Bone;
  upper: Bone;
  fore: Bone;
  hand: Bone;
}

export interface Rig {
  mesh: SkinnedMesh;
  pelvis: Bone;
  spine: Bone;
  chest: Bone;
  neck: Bone;
  head: Bone;
  arms: [ArmBones, ArmBones];
  legs: [LegBones, LegBones];
}

function bone(name: string, x: number, y: number, z = 0, order: "YXZ" | "XYZ" = "YXZ"): Bone {
  const node = new Bone();
  node.name = name;
  node.position.set(x, y, z);
  node.rotation.order = order;
  return node;
}

/** The material of a figure: the colours are in the vertices. */
export const figureMaterial = () =>
  new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });

/**
 * Builds the skinned figure in its bind pose: feet at y = 0, facing +z, legs straight. It is the
 * player's figure unless a shared geometry and material are given (the officers, REQ-061).
 */
export function createRig(
  geometry: BufferGeometry = buildBody(),
  material: Material = figureMaterial(),
): Rig {
  const pelvis = bone("pelvis", 0, HIP_HEIGHT);
  const spine = bone("spine", 0, SPINE_UP);
  const chest = bone("chest", 0, CHEST_UP);
  const neck = bone("neck", 0, NECK_UP);
  const head = bone("head", 0, HEAD_UP);
  pelvis.add(spine);
  spine.add(chest);
  chest.add(neck);
  neck.add(head);
  const arms = SIDES.map((side) => {
    const suffix = side > 0 ? "L" : "R";
    const clavicle = bone(`clavicle${suffix}`, side * CLAVICLE_OUT, SHOULDER_UP);
    const upper = bone(`upperArm${suffix}`, side * (SHOULDER_OUT - CLAVICLE_OUT), 0, 0, "XYZ");
    const fore = bone(`forearm${suffix}`, 0, -UPPER_ARM, 0, "XYZ");
    const hand = bone(`hand${suffix}`, 0, -FOREARM, 0, "XYZ");
    chest.add(clavicle);
    clavicle.add(upper);
    upper.add(fore);
    fore.add(hand);
    return { clavicle, upper, fore, hand };
  }) as [ArmBones, ArmBones];
  const legs = SIDES.map((side) => {
    const suffix = side > 0 ? "L" : "R";
    const thigh = bone(`thigh${suffix}`, side * HIP_HALF_WIDTH, 0);
    const shin = bone(`shin${suffix}`, 0, -THIGH);
    const foot = bone(`foot${suffix}`, 0, -SHIN);
    const toe = bone(`toe${suffix}`, 0, -ANKLE_HEIGHT, BALL_AHEAD, "XYZ");
    pelvis.add(thigh);
    thigh.add(shin);
    shin.add(foot);
    foot.add(toe);
    return { thigh, shin, foot, toe };
  }) as [LegBones, LegBones];
  const bones = [pelvis, spine, chest, neck, head];
  for (const arm of arms) bones.push(arm.clavicle, arm.upper, arm.fore, arm.hand);
  for (const leg of legs) bones.push(leg.thigh, leg.shin, leg.foot, leg.toe);

  const mesh = new SkinnedMesh(geometry, material);
  mesh.name = "player figure";
  mesh.add(pelvis);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // The bounds of a posed figure change every frame; it is always near the camera anyway.
  mesh.frustumCulled = false;
  return { mesh, pelvis, spine, chest, neck, head, arms, legs };
}
