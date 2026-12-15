// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BoxGeometry,
  CapsuleGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshStandardMaterial,
  type BufferGeometry,
} from "three";

/** The player figure: feet at y = 0, facing +z. Legs and arms turn at hip and shoulder pivots. */
export interface Character {
  group: Group;
  leftLeg: Group;
  rightLeg: Group;
  leftArm: Group;
  rightArm: Group;
}

const ARM_SWING = 0.8;

/** A mesh of the figure; small parts cast no shadow, to keep the mover shadow pass short. */
function part(geometry: BufferGeometry, color: number, x: number, y: number, z = 0, casts = true) {
  const mesh = new Mesh(
    geometry,
    new MeshStandardMaterial({ color, roughness: 0.85, flatShading: true }),
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = casts;
  mesh.receiveShadow = true;
  return mesh;
}

/** A limb hanging from a pivot at the given height, so rotation.x swings it. */
function limb(x: number, pivotY: number, ...parts: Mesh[]) {
  const pivot = new Group();
  pivot.position.set(x, pivotY, 0);
  for (const mesh of parts) {
    mesh.position.x -= x;
    mesh.position.y -= pivotY;
    pivot.add(mesh);
  }
  return pivot;
}

/** Builds a clean low-poly figure of about 1.75 m from primitives. */
export function createCharacter(): Character {
  const skin = 0xe2b48f;
  const shirt = 0x2f7f8c;
  const trousers = 0x34405a;
  const shoes = 0x2a2522;

  const leg = (x: number) =>
    limb(
      x,
      0.92,
      part(new CapsuleGeometry(0.075, 0.68, 3, 8), trousers, x, 0.52),
      part(new BoxGeometry(0.12, 0.08, 0.24), shoes, x, 0.04, 0.04, false),
    );
  const arm = (x: number) =>
    limb(
      x,
      1.42,
      part(new CapsuleGeometry(0.055, 0.5, 3, 8), shirt, x, 1.1),
      part(new IcosahedronGeometry(0.06, 1), skin, x, 0.8, 0, false),
    );

  const leftLeg = leg(0.1);
  const rightLeg = leg(-0.1);
  const leftArm = arm(0.23);
  const rightArm = arm(-0.23);
  const group = new Group();
  group.add(
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    part(new CapsuleGeometry(0.17, 0.38, 4, 10), shirt, 0, 1.2),
    part(new CapsuleGeometry(0.16, 0.06, 3, 10), trousers, 0, 0.94, 0, false),
    part(new IcosahedronGeometry(0.12, 2), skin, 0, 1.62),
    part(new IcosahedronGeometry(0.12, 1), 0x3b2a20, 0, 1.66, -0.03, false),
  );
  return { group, leftLeg, rightLeg, leftArm, rightArm };
}

/** Swings the legs by ±swing radians and the arms against them. */
export function poseCharacter(character: Character, swing: number): void {
  character.leftLeg.rotation.x = swing;
  character.rightLeg.rotation.x = -swing;
  character.leftArm.rotation.x = -swing * ARM_SWING;
  character.rightArm.rotation.x = swing * ARM_SWING;
}
