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

/** The colours of a cat, then its sizes in m. */
export type Coat = readonly [
  fur: number,
  accent: number,
  pink: number,
  muzzle: number,
  width: number,
  tall: number,
  leg: number,
  brush: number,
  shin: number,
  paw: number,
];
/** The cats of the player. The grey one is in rider.ts, so that the start code goes without it. */
export const RED: Coat = [
  0xd86b32, 0xa64627, 0xea9b7f, 0xffc28d, 0.36, 0.17, 0.25, 0.055, 0.049, 0.053,
];
export const WHITE: Coat = [
  0xffffff, 0xdad7d5, 0xf3b5bd, 0xffffff, 0.24, 0.12, 0.3, 0.032, 0.035, 0.036,
];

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

/** The parts come in a fixed order, which rider.ts relies on. */
export function createCatModel(coat: Coat) {
  const [fur, accent, pink, muzzle, width, tall, legHeight, brush, shin, paw] = coat;
  const parts: BufferGeometry[] = [];
  const bones: Bone[] = [];

  const body = new Bone();
  bones.push(body);
  function joint(x: number, y: number, z: number) {
    const bone = new Bone();
    bone.position.set(x, y, z);
    body.add(bone);
    bones.push(bone);
    return bone;
  }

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
  oval(0, legHeight + 0.15, 0.25, 0.126, 0.12, 0.112, fur);
  oval(0, legHeight + 0.112, 0.337, 0.073, 0.046, 0.039, muzzle);
  oval(0, legHeight + 0.136, 0.37, 0.026, 0.016, 0.014, pink);
  for (const side of [-1, 1]) {
    const ear = new ConeGeometry(0.064, 0.134, 3).scale(1, 1, 0.68).rotateZ(-side * 0.24);
    part(ear.translate(side * 0.087, legHeight + 0.267, 0.239), fur, body);
    const inset = new ConeGeometry(0.039, 0.088, 3).scale(1, 1, 0.5).rotateZ(-side * 0.24);
    part(inset.translate(side * 0.087, legHeight + 0.264, 0.273), pink, body);
    oval(side * 0.065, legHeight + 0.176, 0.337, 0.016, 0.021, 0.01, 0x343032);
  }

  const tail = joint(0, legHeight + 0.09, -0.26);
  const stem = new SphereGeometry(1, 8, 5).scale(brush, brush, 0.19).rotateX(0.57);
  part(stem.translate(0, legHeight + 0.167, -0.384), fur, tail);
  oval(0, legHeight + 0.24, -0.505, brush * 0.8, brush, 0.056, accent, tail);

  function leg(side: number, z: number) {
    const x = (side * width) / 3;
    const bone = joint(x, legHeight, z);
    oval(x, legHeight * 0.53, z, shin, legHeight * 0.51, 0.044, fur, bone);
    oval(x, 0.031, z + 0.024, paw, 0.031, 0.06, accent, bone);
    return bone;
  }

  const frontLeft = leg(-1, 0.19);
  const frontRight = leg(1, 0.19);
  const rearLeft = leg(-1, -0.19);
  const rearRight = leg(1, -0.19);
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

  return { mesh, pose };
}
