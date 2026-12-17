// SPDX-License-Identifier: GPL-3.0-or-later
import { Vector3 } from "three";
import { expect, it } from "vitest";
import { createCharacter, poseCharacter } from "../../../src/character";
import { createFigurePose } from "../../../src/character/pose";
import { HIP_HEIGHT } from "../../../src/character/rig";
import { picnicPose } from "../../../src/picnic/pose";

it("blends to a kneel and then seats the walker with crossed ankles and outward knees", () => {
  const idle = createFigurePose();
  idle.pelvis.y = HIP_HEIGHT;
  const out = createFigurePose();
  const figure = createCharacter();
  expect(picnicPose(idle, 0, 0, out)).toBe(0);
  expect(out).toEqual(idle);
  expect(picnicPose(idle, 0.42, 0, out)).toBe(0);
  expect(out.pelvis.y).toBe(0.49);
  expect(out.feet[0].z).toBe(-0.41);
  const spread = picnicPose(idle, 1, 0, out);
  expect(spread).toBe(1);
  poseCharacter(figure, out, spread);
  expect(figure.rig.pelvis.position.y).toBe(0.24);
  for (const [index, side] of [
    [0, 1],
    [1, -1],
  ] as const) {
    const { shin, foot } = figure.rig.legs[index];
    expect(shin.getWorldPosition(new Vector3()).x * side).toBeGreaterThan(0.3);
    const ankle = foot.getWorldPosition(new Vector3());
    expect(ankle.x * side).toBeCloseTo(-0.08);
    expect(ankle.z).toBeLessThan(0.24);
  }
  expect(picnicPose(idle, 1, 1, out)).toBe(1);
  expect(out.arms[0].pitch).toBeCloseTo(0.93);
  expect(out.arms[0].roll).toBeCloseTo(0.03);
  expect(out.arms[0].elbow).toBeCloseTo(0.484);
  expect(out.arms[1].pitch).toBe(0.77);
});
