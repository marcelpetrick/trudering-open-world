// SPDX-License-Identifier: GPL-3.0-or-later
import { Box3, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { createCharacter, poseCharacter } from "../../src/character";

describe("createCharacter", () => {
  const character = createCharacter();
  it("stands on its feet at y = 0 and is about 1.75 m tall", () => {
    const box = new Box3().setFromObject(character.group);
    expect(box.min.y).toBeCloseTo(0, 6);
    expect(box.max.y).toBeGreaterThan(1.65);
    expect(box.max.y).toBeLessThan(1.85);
  });
  it("is narrower than the 0.6 m collision capsule", () => {
    const box = new Box3().setFromObject(character.group);
    expect(box.max.x - box.min.x).toBeLessThan(0.6);
    expect(box.max.z - box.min.z).toBeLessThan(0.6);
  });
  it("casts shadows from the body, head and limbs only, and receives them everywhere", () => {
    const meshes: Mesh[] = [];
    character.group.traverse((part) => {
      if (part instanceof Mesh) meshes.push(part);
    });
    expect(meshes).toHaveLength(12);
    // Six draw calls per frame in the mover shadow map: legs, arms, torso and head.
    const casters = meshes.filter((mesh) => mesh.castShadow);
    expect(casters.map((mesh) => mesh.geometry.type)).toEqual([
      "CapsuleGeometry",
      "CapsuleGeometry",
      "CapsuleGeometry",
      "CapsuleGeometry",
      "CapsuleGeometry",
      "IcosahedronGeometry",
    ]);
    expect(meshes.every((mesh) => mesh.receiveShadow)).toBe(true);
  });
});

describe("poseCharacter", () => {
  it("swings the legs in opposition and the arms against the legs", () => {
    const character = createCharacter();
    poseCharacter(character, 0.4);
    expect(character.leftLeg.rotation.x).toBeCloseTo(0.4, 10);
    expect(character.rightLeg.rotation.x).toBeCloseTo(-0.4, 10);
    expect(character.leftArm.rotation.x).toBeCloseTo(-0.32, 10);
    expect(character.rightArm.rotation.x).toBeCloseTo(0.32, 10);
  });
  it("stands straight with no swing", () => {
    const character = createCharacter();
    poseCharacter(character, 0.4);
    poseCharacter(character, 0);
    expect(character.leftLeg.rotation.x).toBe(0);
    expect(character.rightArm.rotation.x).toBeCloseTo(0, 10);
  });
});
