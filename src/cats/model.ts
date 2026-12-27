// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Bone,
  BufferAttribute,
  type BufferGeometry,
  Color,
  ConeGeometry,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  Sphere,
  SphereGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const material = new MeshStandardMaterial({ vertexColors: true, flatShading: true });
type Coat = "red" | "white" | "grey";

/** Colours and sizes (m) of the cats. The grey one lives on the rack of the bicycle (REQ-093). */
const COATS = {
  red: {
    fur: 0xd86b32,
    accent: 0xa64627,
    pink: 0xea9b7f,
    muzzle: 0xffc28d,
    width: 0.36,
    tall: 0.17,
    leg: 0.25,
    brush: 0.055,
    shin: 0.049,
    paw: 0.053,
  },
  white: {
    fur: 0xffffff,
    accent: 0xdad7d5,
    pink: 0xf3b5bd,
    muzzle: 0xffffff,
    width: 0.24,
    tall: 0.12,
    leg: 0.3,
    brush: 0.032,
    shin: 0.035,
    paw: 0.036,
  },
  grey: {
    fur: 0x8d949c,
    accent: 0x656c75,
    pink: 0xd9a3a6,
    muzzle: 0xd5d8db,
    width: 0.28,
    tall: 0.135,
    leg: 0.27,
    brush: 0.042,
    shin: 0.04,
    paw: 0.043,
  },
} as const;

// Horizontal envelope in metres for every coat, through the full gait and sit pose.
export const CAT_RADIUS = 0.68;
/** A cat bounding after the pogo stick (REQ-047) rises this high in each leap of this length. */
export const BOUND_HEIGHT = 0.25;
export const BOUND_LENGTH = 1.1;
/** Below this speed (m/s) the leaps flatten out, so a cat slowing into its slot lands. */
export const BOUND_PACE = 2;
/** Leg turn (rad) of the stretched leap: front legs reach forward, rear legs push back. */
const LEAP_REACH = 0.8;

/**
 * Height of a bounding cat above the ground after running this far (m) at this speed (m/s);
 * 0 when not bounding.
 */
export function boundLift(travel: number, speed: number, bounding: boolean): number {
  if (!bounding) return 0;
  const pace = Math.min(1, speed / BOUND_PACE);
  return BOUND_HEIGHT * pace * Math.sin(Math.PI * ((travel / BOUND_LENGTH) % 1));
}

export function createCatModel(coat: Coat) {
  const { fur, accent, pink, muzzle, width, tall, leg: legHeight, brush, shin, paw } = COATS[coat];
  const parts: BufferGeometry[] = [];
  const bones: Bone[] = [];

  const body = new Bone();
  bones.push(body);
  /** A joint at this place of the standing cat. */
  function joint(x: number, y: number, z: number, parent = body) {
    const bone = new Bone();
    bone.position.set(x, y, z).sub(parent.position);
    parent.add(bone);
    bones.push(bone);
    return bone;
  }

  const tail = joint(0, legHeight + 0.09, -0.26);
  const hip = (side: number, z: number) => joint((side * width) / 3, legHeight, z);
  const frontLeft = hip(-1, 0.19);
  const frontRight = hip(1, 0.19);
  const rearLeft = hip(-1, -0.19);
  const rearRight = hip(1, -0.19);
  // The head turns at the neck and each ear at its root (REQ-093). Only perk moves them.
  const head = joint(0, legHeight + 0.12, 0.17);
  const ears = [-1, 1].map((side) => joint(side * 0.075, legHeight + 0.21, 0.24, head));

  function part(geometry: BufferGeometry, color: number, bone: Bone) {
    const vertexCount = geometry.getAttribute("position").count;
    const tint = new Color(color);
    const colors = new Float32Array(vertexCount * 3);
    const weights = new Float32Array(vertexCount * 4);
    const indices = new Uint16Array(vertexCount * 4);
    const index = bones.indexOf(bone);
    for (let i = 0; i < vertexCount; i++) {
      tint.toArray(colors, i * 3);
      weights[i * 4] = 1;
      indices[i * 4] = index;
    }
    geometry.setAttribute("color", new BufferAttribute(colors, 3));
    geometry.setAttribute("skinIndex", new BufferAttribute(indices, 4));
    geometry.setAttribute("skinWeight", new BufferAttribute(weights, 4));
    parts.push(geometry);
  }

  function oval(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    color: number,
    bone = body,
  ) {
    part(new SphereGeometry(1, 8, 5).scale(sx, sy, sz).translate(x, y, z), color, bone);
  }

  oval(0, legHeight + 0.07, 0, width / 2, tall, 0.29, fur);
  oval(0, legHeight + 0.15, 0.25, 0.126, 0.12, 0.112, fur, head);
  oval(0, legHeight + 0.112, 0.337, 0.073, 0.046, 0.039, muzzle, head);
  oval(0, legHeight + 0.136, 0.37, 0.026, 0.016, 0.014, pink, head);
  ears.forEach((bone, i) => {
    const side = i * 2 - 1;
    const ear = new ConeGeometry(0.064, 0.134, 3).scale(1, 1, 0.68).rotateZ(-side * 0.24);
    part(ear.translate(side * 0.087, legHeight + 0.267, 0.239), fur, bone);
    const inset = new ConeGeometry(0.039, 0.088, 3).scale(1, 1, 0.5).rotateZ(-side * 0.24);
    part(inset.translate(side * 0.087, legHeight + 0.264, 0.273), pink, bone);
    oval(side * 0.065, legHeight + 0.176, 0.337, 0.016, 0.021, 0.01, 0x343032, head);
  });

  const stem = new SphereGeometry(1, 8, 5).scale(brush, brush, 0.19).rotateX(0.57);
  part(stem.translate(0, legHeight + 0.167, -0.384), fur, tail);
  oval(0, legHeight + 0.24, -0.505, brush * 0.8, brush, 0.056, accent, tail);

  for (const bone of [frontLeft, frontRight, rearLeft, rearRight]) {
    const { x, z } = bone.position;
    oval(x, legHeight * 0.53, z, shin, legHeight * 0.51, 0.044, fur, bone);
    oval(x, 0.031, z + 0.024, paw, 0.031, 0.06, accent, bone);
  }
  // Each indexed primitive has the same attributes and skinning layout.
  const geometry = mergeGeometries(parts);
  for (const source of parts) source.dispose();

  const mesh = new SkinnedMesh(geometry, material);
  mesh.castShadow = true;
  mesh.add(body);
  mesh.bind(new Skeleton(bones));
  // Bound every coat across the full leg and tail swing.
  mesh.boundingSphere = new Sphere(new Vector3(0, 0.25, 0), 0.8);

  /** leap (0 to 1) blends the trot into the stretched leap of a bounding cat. */
  function pose(phase: number, sitting: boolean, leap = 0) {
    const trot = 0.36 * Math.sin(phase) * (1 - leap);
    const reach = LEAP_REACH * leap;
    body.position.y = sitting ? -0.06 : 0;
    body.rotation.x = sitting ? -0.32 : 0;
    frontLeft.rotation.x = sitting ? -0.12 : trot - reach;
    frontRight.rotation.x = sitting ? -0.12 : -trot - reach;
    rearLeft.rotation.x = sitting ? -1 : -trot + reach;
    rearRight.rotation.x = sitting ? -1 : trot + reach;
    tail.rotation.y = sitting ? 0.6 : 0.3 * Math.sin(phase);
  }

  /**
   * Angles (rad) on top of the pose: the ears forward, the tail up and the nose up. A cat that
   * nobody perks keeps the shape it was built in.
   */
  function perk(ear: number, tailUp: number, nose: number) {
    for (const bone of ears) bone.rotation.x = ear;
    tail.rotation.x = tailUp;
    head.rotation.x = -nose;
  }

  return { mesh, pose, perk };
}
