// SPDX-License-Identifier: GPL-3.0-or-later
import { Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { postMatrix, postSpin, postTip } from "../../../src/street/postPose";
import { BENT_TILT, LYING, UPRIGHT, type Post, type PostState } from "../../../src/street/posts";

const flat = () => 2;
const name: Post = { kind: "streetName", ref: 0, x: 10, z: 20, radius: 0.03, height: 2.83 };
const lamp: Post = { ...name, kind: "lamp", height: 6.5, arm: Math.PI / 2 };
const sign: Post = { ...name, kind: "sign", height: 3.1, face: 0 };
const at = (matrix: Matrix4, x: number, y: number, z: number) =>
  new Vector3(x, y, z).applyMatrix4(matrix).toArray();
const lying = (extra: Partial<PostState> = {}): PostState => ({
  ...UPRIGHT,
  stage: "broken",
  toward: [1, 0],
  tilt: LYING,
  ...extra,
});

describe("REQ-041 post pose", () => {
  it("leaves an upright post where it stands", () => {
    expect(postMatrix(name, UPRIGHT, flat).equals(new Matrix4())).toBe(true);
  });

  it("leans a bent post 20 degrees about its foot, away from the car", () => {
    const bent = { ...UPRIGHT, stage: "bent" as const, toward: [0, 1] as const, tilt: BENT_TILT };
    const matrix = postMatrix(name, bent, flat);
    const foot = at(matrix, 10, 2, 20);
    expect(foot.map((value) => +value.toFixed(9))).toEqual([10, 2, 20]);
    const top = at(matrix, 10, 2 + 2.83, 20);
    expect(top[0]).toBeCloseTo(10, 9);
    expect(top[1]).toBeCloseTo(2 + 2.83 * Math.cos(BENT_TILT), 9);
    expect(top[2]).toBeCloseTo(20 + 2.83 * Math.sin(BENT_TILT), 9);
  });

  it("lays a fallen post along the hit, slid and lifted onto the ground", () => {
    const matrix = postMatrix(name, lying({ slide: 1.5 }), (x) => (x > 11 ? 3 : 2));
    const top = at(matrix, 10, 2 + 2.83, 20);
    expect(top[0]).toBeCloseTo(10 + 1.5 + 2.83, 9);
    // The foot stands on the ground where it slid to, lifted by the half thickness.
    expect(top[1]).toBeCloseTo(3 + 0.04, 9);
    expect(top[2]).toBeCloseTo(20, 9);
    expect(postTip(name, lying({ slide: 1.5 }))).toEqual([10 + 1.5 + 2.83, 20]);
  });

  it("turns a lamp arm and a signal head across the fall, and a sign face along it", () => {
    // The arm points to +z: falling toward +x it lies flat already, toward +z it turns a quarter.
    expect(postSpin(lamp, [1, 0])).toBeCloseTo(0, 12);
    expect(postSpin(lamp, [0, 1])).toBeCloseTo(-Math.PI / 2, 12);
    expect(postSpin({ ...lamp, arm: 0 }, [1, 0])).toBeCloseTo(-Math.PI / 2, 12);
    expect(postSpin(sign, [1, 0])).toBeCloseTo(0, 12);
    expect(postSpin(sign, [0, 1])).toBeCloseTo(-Math.PI / 2, 12);
    expect(postSpin(sign, [-1, 0])).toBeCloseTo(0, 12);
    expect(postSpin(name, [1, 0])).toBe(0);
    const matrix = postMatrix(lamp, lying(), flat);
    const foot = new Vector3(10, 2.08, 20);
    const arm = new Vector3(10, 2 + 6.42, 21.35).applyMatrix4(matrix).sub(foot);
    expect(arm.y).toBeCloseTo(0, 9);
    expect(Math.abs(arm.z)).toBeCloseTo(1.35, 9);
  });

  it("turns only as far as the post has fallen", () => {
    // The arm points along the fall (+x); half fallen, it has made an eighth of a turn.
    const along = { ...lamp, arm: 0 };
    const half = postMatrix(along, lying({ tilt: LYING / 2 }), flat);
    expect(at(half, 11.35, 8.42, 20)[2]).toBeCloseTo(20 + 1.35 * Math.SQRT1_2, 9);
    const bent = { ...lying({ tilt: BENT_TILT }), stage: "bent" as const };
    expect(at(postMatrix(along, bent, flat), 11.35, 8.42, 20)[2]).toBeCloseTo(20, 9);
  });
});
