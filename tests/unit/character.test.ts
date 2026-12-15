// SPDX-License-Identifier: GPL-3.0-or-later
import { Box3, Mesh, SkinnedMesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createCharacter, poseCharacter } from "../../src/character";
import { gaitPose, spawnGait } from "../../src/character/gait";

describe("createCharacter", () => {
  const character = createCharacter();
  const box = () => {
    character.group.updateMatrixWorld(true);
    character.rig.mesh.computeBoundingBox();
    return new Box3().setFromObject(character.group);
  };
  it("stands on its feet at y = 0 and is about 1.75 m tall", () => {
    expect(box().min.y).toBeCloseTo(0, 6);
    expect(box().max.y).toBeGreaterThan(1.7);
    expect(box().max.y).toBeLessThan(1.8);
  });
  it("is narrower than the 0.6 m collision capsule", () => {
    expect(box().max.x - box().min.x).toBeLessThan(0.6);
    expect(box().max.z - box().min.z).toBeLessThan(0.6);
  });
  it("is one skinned mesh with one material, under 5000 triangles, that casts and receives shadows", () => {
    const meshes: Mesh[] = [];
    character.group.traverse((part) => {
      if (part instanceof Mesh) meshes.push(part);
    });
    expect(meshes).toEqual([character.rig.mesh]);
    const mesh = character.rig.mesh;
    expect(mesh).toBeInstanceOf(SkinnedMesh);
    expect(Array.isArray(mesh.material)).toBe(false);
    const triangles = mesh.geometry.getAttribute("position").count / 3;
    console.log(`figure: ${triangles} triangles, ${mesh.skeleton.bones.length} bones`);
    expect(triangles).toBeLessThan(5000);
    expect([mesh.castShadow, mesh.receiveShadow]).toEqual([true, true]);
  });
  it("has knees, elbows, feet, a spine and a head: 14 bones", () => {
    expect(character.rig.mesh.skeleton.bones.map((bone) => bone.name)).toEqual([
      "pelvis",
      "spine",
      "chest",
      "head",
      "upperArmL",
      "forearmL",
      "upperArmR",
      "forearmR",
      "thighL",
      "shinL",
      "footL",
      "thighR",
      "shinR",
      "footR",
    ]);
  });
  it("binds every vertex to exactly one bone", () => {
    const weights = character.rig.mesh.geometry.getAttribute("skinWeight");
    for (let i = 0; i < weights.count; i++) {
      expect([weights.getX(i), weights.getY(i), weights.getZ(i), weights.getW(i)]).toEqual([
        1, 0, 0, 0,
      ]);
    }
  });
});

describe("poseCharacter", () => {
  it("puts the ankles on the targets of the pose", () => {
    const character = createCharacter();
    const pose = gaitPose(spawnGait(), 0);
    pose.feet[0] = { x: 0.12, y: 0.1, z: 0.2, pitch: 0.2, yaw: 0.1 };
    poseCharacter(character, pose);
    character.group.updateMatrixWorld(true);
    const ankle = character.rig.legs[0].foot.getWorldPosition(new Vector3());
    expect(ankle.x).toBeCloseTo(0.12, 9);
    expect(ankle.y).toBeCloseTo(0.1, 9);
    expect(ankle.z).toBeCloseTo(0.2, 9);
  });
});
