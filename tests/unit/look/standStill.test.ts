// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: things that never move cost no matrices.
import { Group, Matrix4, Object3D, Scene } from "three";
import { expect, it, vi } from "vitest";
import { standStill } from "../../../src/look/standStill";

it("places an object with its parts once, and never again", () => {
  const scene = new Scene();
  const group = new Group();
  const part = new Object3D();
  scene.add(group.add(part));
  group.position.set(3, 0, 0);
  part.position.set(0, 2, 0);
  standStill(group);
  expect(part.matrixWorld.toArray().slice(12, 15)).toEqual([3, 2, 0]);

  const compose = vi.spyOn(Matrix4.prototype, "compose");
  const multiply = vi.spyOn(Matrix4.prototype, "multiplyMatrices");
  scene.updateMatrixWorld();
  // Only the scene itself still works out its place.
  expect(compose).toHaveBeenCalledTimes(1);
  expect(multiply).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  expect(part.matrixWorld.toArray().slice(12, 15)).toEqual([3, 2, 0]);
});
