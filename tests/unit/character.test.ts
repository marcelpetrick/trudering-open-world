// SPDX-License-Identifier: GPL-3.0-or-later
import { Box3, Mesh, MeshStandardMaterial, SkinnedMesh, Vector3 } from "three";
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
  it("is one smooth skinned mesh with one material, 10,000 to 20,000 triangles, that casts and receives shadows", () => {
    const meshes: Mesh[] = [];
    character.group.traverse((part) => {
      if (part instanceof Mesh) meshes.push(part);
    });
    expect(meshes).toEqual([character.rig.mesh]);
    const mesh = character.rig.mesh;
    expect(mesh).toBeInstanceOf(SkinnedMesh);
    expect(Array.isArray(mesh.material)).toBe(false);
    const material = mesh.material as MeshStandardMaterial;
    expect([material.flatShading, material.vertexColors]).toEqual([false, true]);
    const index = mesh.geometry.index;
    expect(index).not.toBeNull();
    const triangles = (index?.count ?? 0) / 3;
    console.log(`figure: ${triangles} triangles, ${mesh.skeleton.bones.length} bones`);
    expect(triangles).toBeGreaterThanOrEqual(10_000);
    expect(triangles).toBeLessThanOrEqual(20_000);
    expect([mesh.castShadow, mesh.receiveShadow]).toEqual([true, true]);
  });
  it("has a neck, collarbones, hands and toes besides knees, elbows, feet, a spine and a head: 21 bones", () => {
    expect(character.rig.mesh.skeleton.bones.map((bone) => bone.name)).toEqual([
      "pelvis",
      "spine",
      "chest",
      "neck",
      "head",
      "clavicleL",
      "upperArmL",
      "forearmL",
      "handL",
      "clavicleR",
      "upperArmR",
      "forearmR",
      "handR",
      "thighL",
      "shinL",
      "footL",
      "toeL",
      "thighR",
      "shinR",
      "footR",
      "toeR",
    ]);
  });
  it("blends the skin over the joints: weights add up to 1, at most two bones per vertex", () => {
    const weights = character.rig.mesh.geometry.getAttribute("skinWeight");
    let blended = 0;
    for (let i = 0; i < weights.count; i++) {
      const w = [weights.getX(i), weights.getY(i), weights.getZ(i), weights.getW(i)] as const;
      expect(Math.min(...w)).toBeGreaterThanOrEqual(0);
      expect(w[0] + w[1] + w[2] + w[3]).toBeCloseTo(1, 6);
      expect([w[2], w[3]]).toEqual([0, 0]);
      if ((w[0] as number) > 0.02 && (w[1] as number) > 0.02) blended += 1;
    }
    console.log(`blended vertices: ${blended} of ${weights.count}`);
    expect(blended / weights.count).toBeGreaterThanOrEqual(0.1);
  });
  it("puts skin, cloth or shoe on every bone, fingers on the hands and a face on the head", () => {
    const geometry = character.rig.mesh.geometry;
    const bones = geometry.getAttribute("skinIndex");
    const weights = geometry.getAttribute("skinWeight");
    const colors = geometry.getAttribute("color");
    const perBone = character.rig.mesh.skeleton.bones.map(() => ({
      count: 0,
      colors: new Set<string>(),
    }));
    for (let i = 0; i < bones.count; i++) {
      const bone = weights.getX(i) >= 0.5 ? bones.getX(i) : bones.getY(i);
      const entry = perBone[bone] as { count: number; colors: Set<string> };
      entry.count += 1;
      entry.colors.add(
        [colors.getX(i), colors.getY(i), colors.getZ(i)].map((c) => c.toFixed(3)).join(),
      );
    }
    const names = character.rig.mesh.skeleton.bones.map((bone) => bone.name);
    const at = (name: string) =>
      perBone[names.indexOf(name)] as { count: number; colors: Set<string> };
    for (const name of names) expect(at(name).count, name).toBeGreaterThan(20);
    expect(at("handL").count).toBeGreaterThanOrEqual(150);
    expect(at("handR").count).toBeGreaterThanOrEqual(150);
    // Skin, hair, eye white, iris, brows and lips at least.
    expect(at("head").colors.size).toBeGreaterThanOrEqual(6);
    // Cloth shaded in code: woven trousers and jacket, not one flat colour.
    expect(at("shinL").colors.size).toBeGreaterThanOrEqual(20);
    expect(at("chest").colors.size).toBeGreaterThanOrEqual(20);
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
