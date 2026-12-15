// SPDX-License-Identifier: GPL-3.0-or-later
// The player figure: one skinned mesh on a 14-bone skeleton, built from primitives.
// Every vertex follows exactly one bone, so the figure is one draw call and one material.
import {
  Bone,
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
} from "three";

/** Thigh and shin length in metres. */
export const THIGH = 0.43;
export const SHIN = 0.43;
/** Height of the ankle joint above the sole. */
export const ANKLE_HEIGHT = 0.08;
/** Hip joint height in the bind pose (straight legs). */
export const HIP_HEIGHT = ANKLE_HEIGHT + THIGH + SHIN;
/** Hip joints sit this far left and right of the pelvis centre. */
export const HIP_HALF_WIDTH = 0.1;
/** Heel contact point behind the ankle, and ball of the foot ahead of it. */
export const HEEL_BACK = 0.06;
export const BALL_AHEAD = 0.13;
const TOE_AHEAD = 0.19;
const SPINE_UP = 0.1;
const CHEST_UP = 0.2;
const NECK_UP = 0.27;
const SHOULDER_UP = 0.22;
const SHOULDER_OUT = 0.19;
const UPPER_ARM = 0.28;
const FOREARM = 0.25;

/** +1 for the left side (+x), -1 for the right side (-x); index 0 is left. */
export const SIDES = [1, -1] as const;

export interface LegBones {
  thigh: Bone;
  shin: Bone;
  foot: Bone;
}

export interface ArmBones {
  upper: Bone;
  fore: Bone;
}

export interface Rig {
  mesh: SkinnedMesh;
  pelvis: Bone;
  spine: Bone;
  chest: Bone;
  head: Bone;
  arms: [ArmBones, ArmBones];
  legs: [LegBones, LegBones];
}

const SKIN = 0xe2b48f;
const SHIRT = 0x2f7f8c;
const TROUSERS = 0x34405a;
const SHOES = 0x2a2522;
const SOLE = 0xd9d4cc;
const HAIR = 0x3b2a20;
const EYES = 0x1d1a18;

function bone(name: string, x: number, y: number, z = 0): Bone {
  const node = new Bone();
  node.name = name;
  node.position.set(x, y, z);
  node.rotation.order = "YXZ";
  return node;
}

/** One primitive in bind-pose figure space, coloured and bound to one bone. */
interface Part {
  geometry: BufferGeometry;
  bone: number;
  color: number;
  at: [number, number, number];
  scale?: [number, number, number];
}

/** Merges the parts into one geometry with colour and rigid skin weights. */
export function mergeParts(parts: Part[]): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const weights: number[] = [];
  const color = new Color();
  for (const part of parts) {
    const [sx, sy, sz] = part.scale ?? [1, 1, 1];
    const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    geometry.scale(sx, sy, sz).translate(...part.at);
    const source = geometry.getAttribute("position");
    color.setHex(part.color);
    for (let i = 0; i < source.count; i++) {
      positions.push(source.getX(i), source.getY(i), source.getZ(i));
      colors.push(color.r, color.g, color.b);
      indices.push(part.bone, 0, 0, 0);
      weights.push(1, 0, 0, 0);
    }
  }
  const merged = new BufferGeometry();
  merged.setAttribute("position", new Float32BufferAttribute(positions, 3));
  merged.setAttribute("color", new Float32BufferAttribute(colors, 3));
  merged.setAttribute("skinIndex", new Uint16BufferAttribute(indices, 4));
  merged.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
  merged.computeVertexNormals();
  return merged;
}

const capsule = (radius: number, length: number) => new CapsuleGeometry(radius, length, 3, 8);

/** Builds the skinned figure in its bind pose: feet at y = 0, facing +z, legs straight. */
export function createRig(): Rig {
  const pelvis = bone("pelvis", 0, HIP_HEIGHT);
  const spine = bone("spine", 0, SPINE_UP);
  const chest = bone("chest", 0, CHEST_UP);
  const head = bone("head", 0, NECK_UP);
  pelvis.add(spine);
  spine.add(chest);
  chest.add(head);
  const arms = SIDES.map((side) => {
    const upper = bone(side > 0 ? "upperArmL" : "upperArmR", side * SHOULDER_OUT, SHOULDER_UP);
    const fore = bone(side > 0 ? "forearmL" : "forearmR", 0, -UPPER_ARM);
    upper.rotation.order = "XYZ";
    fore.rotation.order = "XYZ";
    chest.add(upper);
    upper.add(fore);
    return { upper, fore };
  }) as [ArmBones, ArmBones];
  const legs = SIDES.map((side) => {
    const thigh = bone(side > 0 ? "thighL" : "thighR", side * HIP_HALF_WIDTH, 0);
    const shin = bone(side > 0 ? "shinL" : "shinR", 0, -THIGH);
    const foot = bone(side > 0 ? "footL" : "footR", 0, -SHIN);
    pelvis.add(thigh);
    thigh.add(shin);
    shin.add(foot);
    return { thigh, shin, foot };
  }) as [LegBones, LegBones];
  const bones = [pelvis, spine, chest, head];
  for (const arm of arms) bones.push(arm.upper, arm.fore);
  for (const leg of legs) bones.push(leg.thigh, leg.shin, leg.foot);
  const index = (node: Bone) => bones.indexOf(node);

  const chestY = HIP_HEIGHT + SPINE_UP + CHEST_UP;
  const shoulderY = chestY + SHOULDER_UP;
  const headY = chestY + NECK_UP;
  const parts: Part[] = [
    {
      geometry: capsule(0.15, 0.06),
      bone: 0,
      color: TROUSERS,
      at: [0, HIP_HEIGHT + 0.02, 0],
      scale: [1, 1, 0.75],
    },
    {
      geometry: capsule(0.14, 0.12),
      bone: 1,
      color: SHIRT,
      at: [0, HIP_HEIGHT + 0.16, 0],
      scale: [1, 1, 0.72],
    },
    {
      geometry: capsule(0.17, 0.14),
      bone: 2,
      color: SHIRT,
      at: [0, chestY + 0.09, 0],
      scale: [1, 1, 0.68],
    },
    {
      geometry: new CylinderGeometry(0.045, 0.05, 0.1, 8),
      bone: 2,
      color: SKIN,
      at: [0, chestY + 0.26, 0],
    },
    {
      geometry: new IcosahedronGeometry(0.11, 2),
      bone: 3,
      color: SKIN,
      at: [0, headY + 0.12, 0],
      scale: [0.9, 1.08, 1],
    },
    {
      geometry: new IcosahedronGeometry(0.112, 1),
      bone: 3,
      color: HAIR,
      at: [0, headY + 0.16, -0.02],
      scale: [0.95, 0.85, 1],
    },
    {
      geometry: new BoxGeometry(0.03, 0.04, 0.04),
      bone: 3,
      color: SKIN,
      at: [0, headY + 0.11, 0.1],
    },
    {
      geometry: new BoxGeometry(0.022, 0.018, 0.01),
      bone: 3,
      color: EYES,
      at: [0.038, headY + 0.14, 0.098],
    },
    {
      geometry: new BoxGeometry(0.022, 0.018, 0.01),
      bone: 3,
      color: EYES,
      at: [-0.038, headY + 0.14, 0.098],
    },
  ];
  SIDES.forEach((side, i) => {
    const arm = arms[i] as ArmBones;
    const leg = legs[i] as LegBones;
    const ax = side * SHOULDER_OUT;
    const lx = side * HIP_HALF_WIDTH;
    parts.push(
      {
        geometry: capsule(0.052, 0.2),
        bone: index(arm.upper),
        color: SHIRT,
        at: [ax, shoulderY - 0.13, 0],
      },
      {
        geometry: capsule(0.042, 0.17),
        bone: index(arm.fore),
        color: SKIN,
        at: [ax, shoulderY - UPPER_ARM - 0.12, 0],
      },
      {
        geometry: capsule(0.04, 0.05),
        bone: index(arm.fore),
        color: SKIN,
        at: [ax, shoulderY - UPPER_ARM - FOREARM - 0.04, 0],
        scale: [0.8, 1, 1],
      },
      {
        geometry: capsule(0.078, 0.3),
        bone: index(leg.thigh),
        color: TROUSERS,
        at: [lx, HIP_HEIGHT - 0.2, 0],
      },
      {
        geometry: capsule(0.062, 0.32),
        bone: index(leg.shin),
        color: TROUSERS,
        at: [lx, HIP_HEIGHT - THIGH - 0.21, 0],
      },
      {
        geometry: new BoxGeometry(0.1, 0.07, HEEL_BACK + TOE_AHEAD + 0.02),
        bone: index(leg.foot),
        color: SHOES,
        at: [lx, 0.045, (TOE_AHEAD - HEEL_BACK) / 2],
      },
      {
        geometry: new BoxGeometry(0.104, 0.02, HEEL_BACK + TOE_AHEAD + 0.02),
        bone: index(leg.foot),
        color: SOLE,
        at: [lx, 0.01, (TOE_AHEAD - HEEL_BACK) / 2],
      },
    );
  });

  const mesh = new SkinnedMesh(
    mergeParts(parts),
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }),
  );
  mesh.add(pelvis);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // The bounds of a posed figure change every frame; it is always near the camera anyway.
  mesh.frustumCulled = false;
  return { mesh, pelvis, spine, chest, head, arms, legs };
}
