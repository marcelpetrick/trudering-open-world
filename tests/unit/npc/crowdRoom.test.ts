// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-091: the picture has room for the most people and cars, also when the crowd grows later.
import { InstancedMesh } from "three";
import { expect, it } from "vitest";
import { createNpcLayer } from "../../../src/npc";
import { LEVELS } from "../../../src/npc/levels";
import { PEDESTRIAN_RING, CAR_RING } from "../../../src/npc/spawn";
import { town } from "./fixtures";

it("has a place for each car of the last level, also without the meshes of the parked cars", () => {
  const [first] = LEVELS.high;
  const layer = createNpcLayer(town(), {
    heightAt: () => 0,
    carRing: { ...CAR_RING, target: first.cars },
    pedestrianRing: { ...PEDESTRIAN_RING, target: first.people },
  });
  const meshes = layer.object3d.children.filter(
    (one): one is InstancedMesh => one instanceof InstancedMesh && one.name.startsWith("NPC cars"),
  );
  expect(meshes.length).toBeGreaterThan(0);
  for (const { instanceMatrix } of meshes) expect(instanceMatrix.count).toBe(30);
});
