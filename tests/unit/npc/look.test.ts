// SPDX-License-Identifier: GPL-3.0-or-later
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  createFigureGeometry,
  handAt,
  ELBOW_HEIGHT,
  LIMB,
  MOUTH,
  PART,
  SHOULDER_HEIGHT,
} from "../../../src/npc/look";

describe("NPC looks", () => {
  it("builds a figure with legs and arms that swing about the hips and shoulders", () => {
    const geometry = createFigureGeometry();
    const limbs = Array.from(geometry.getAttribute("limb").array);
    const parts = Array.from(geometry.getAttribute("part").array);
    const positions = Array.from(geometry.getAttribute("position").array);
    expect(new Set(limbs)).toEqual(new Set(Object.values(LIMB)));
    expect(new Set(parts)).toEqual(new Set(Object.values(PART)));
    const ys = positions.filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBeCloseTo(1.75, 6);
    // Left limbs are on +x (the figure faces +z, so its left is +x).
    limbs.forEach((limb, i) => {
      const x = positions[i * 3] ?? 0;
      if (limb === LIMB.leftLeg || limb === LIMB.leftArm) expect(x).toBeGreaterThan(0);
      if (limb === LIMB.rightLeg || limb === LIMB.rightArm) expect(x).toBeLessThan(0);
      if (limb === LIMB.rightForearm) expect(x).toBeLessThan(0);
    });
  });

  it("REQ-079 has round limbs, and still gives the card less work for each person", () => {
    const geometry = createFigureGeometry();
    const { position, normal, part, limb } = geometry.attributes;
    // The twelve plain boxes had 360 corners, each with a run of the shader, and 120 triangles.
    expect(position?.count).toBe(207);
    expect((geometry.index?.count ?? NaN) / 3).toBe(280);
    const at = (of: typeof position, i: number) =>
      new Vector3().fromBufferAttribute(of as never, i);
    const corners = Array.from({ length: position?.count ?? 0 }, (_, i) => i);
    for (const i of corners) expect(at(normal, i).length()).toBeCloseTo(1, 5);
    // Every triangle faces the same way as the light of its corners: none is inside out.
    const index = Array.from(geometry.index?.array ?? []);
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = index.slice(i, i + 3) as [number, number, number];
      const [p, q, r] = [a, b, c].map((corner) => at(position, corner)) as [
        Vector3,
        Vector3,
        Vector3,
      ];
      const facing = q.sub(p).cross(r.sub(p));
      for (const corner of [a, b, c]) expect(facing.dot(at(normal, corner))).toBeGreaterThan(0);
    }
    const of = (wanted: number, on: number) =>
      corners.filter((i) => part?.getX(i) === wanted && limb?.getX(i) === on);
    // The head looks round from above, not square, and is narrower at the neck.
    const width = (y: number) =>
      Math.max(
        ...of(PART.skin, LIMB.body)
          .filter((i) => Math.abs((position?.getY(i) ?? NaN) - y) < 1e-6)
          .map((i) => position?.getX(i) ?? NaN),
      );
    expect(width(1.42)).toBeLessThan(0.6 * width(1.675));
    // No sleeve is open where an arm can turn it to the eye: at the shoulder and at the elbow one
    // corner closes it.
    const ends = ([y, on]: readonly [number, number]) =>
      of(PART.top, on).filter((i) => Math.abs((position?.getY(i) ?? NaN) - y) < 1e-6);
    for (const end of [
      [1.42, LIMB.leftArm],
      [1.42, LIMB.rightArm],
      [ELBOW_HEIGHT, LIMB.rightArm],
      [ELBOW_HEIGHT + 0.05, LIMB.rightForearm],
    ] as const)
      expect(ends(end)).toHaveLength(1);
    // Both hands show skin, on the arms that swing.
    for (const arm of [LIMB.leftArm, LIMB.rightForearm]) expect(of(PART.skin, arm)).toHaveLength(9);
    // Two dark eyes look ahead.
    const eyes = of(PART.shoes, LIMB.body);
    expect(eyes).toHaveLength(8);
    for (const i of eyes) {
      expect(position?.getZ(i)).toBeCloseTo(0.106, 6);
      expect(normal?.getZ(i)).toBe(1);
    }
    // The hair goes further down at the back than over the brow.
    const hair = of(PART.hair, LIMB.body).map((i) => at(position, i));
    const lowest = (side: number) =>
      Math.min(...hair.filter(({ z }) => side * z > 0.08).map(({ y }) => y));
    expect(lowest(-1)).toBeLessThan(lowest(1) - 0.05);
  });

  it("cuts only the right arm at the elbow, and it looks whole while it hangs (REQ-088)", () => {
    const geometry = createFigureGeometry();
    const limbs = Array.from(geometry.getAttribute("limb").array);
    const position = geometry.getAttribute("position");
    const reach = (limb: number) => {
      const ys = limbs.flatMap((one, i) => (one === limb ? [position.getY(i)] : []));
      return [Math.min(...ys), Math.max(...ys)].map((y) => Number(y.toFixed(3)));
    };
    expect(reach(LIMB.leftArm)).toEqual([0.78, 1.42]);
    expect(reach(LIMB.rightArm)).toEqual([ELBOW_HEIGHT, 1.42]);
    // It goes on above the elbow, so that a folded arm has no gap there.
    expect(reach(LIMB.rightForearm)).toEqual([0.78, 1.15]);
    // The shader takes both parts of the right arm by their numbers.
    expect([LIMB.rightArm, LIMB.rightForearm]).toEqual([4, 5]);
  });

  it("knows where the right hand is when the arm is raised and folded (REQ-088)", () => {
    const at = (raise: number, fold: number) =>
      handAt(raise, fold).map((value) => Number(value.toFixed(3)));
    expect(at(0, 0)).toEqual([-0.245, 0.78, 0]);
    // Straight ahead, and with the forearm up.
    expect(at(Math.PI / 2, 0)).toEqual([-0.245, SHOULDER_HEIGHT, 0.62]);
    const [x, y, z] = at(0, Math.PI / 2);
    expect([y, z]).toEqual([ELBOW_HEIGHT, 0.32]);
    expect(x).toBeCloseTo(-0.137, 3);
    // The hand of a smoker is beside the mouth, in front of the face.
    const hand = handAt(0.925, 2.47);
    expect(Math.hypot(...MOUTH.map((value, i) => value - (hand[i] ?? 0)))).toBeLessThan(0.11);
    expect(hand[2]).toBeGreaterThan(MOUTH[2] + 0.04);
  });
});
