// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: what the arrest scene shows: officers, stars and speech bubbles.
import { InstancedMesh, Matrix4, SkinnedMesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createFigurePose } from "../../../src/character/pose";
import { MOST_OFFICERS, type Player3D } from "../../../src/police/arrest";
import { ARREST_LINES } from "../../../src/police/arrestLines";
import { BUBBLE_LIFT, createArrestStage, STARS } from "../../../src/police/arrestStage";
import { fakeCanvas } from "../street/fakeCanvas";

const somebody = (changes: Partial<Player3D> = {}): Player3D => {
  const pose = createFigurePose();
  pose.pelvis.y = 0.92;
  return {
    ...{ x: 1, y: 2, z: 3, heading: 0.5, shown: true, dizzy: false, line: undefined, pose },
    ...changes,
  };
};

function setup() {
  const stage = createArrestStage(fakeCanvas());
  const officers = stage.group.children.filter(
    (part): part is SkinnedMesh => part instanceof SkinnedMesh,
  );
  const [stars, bubbles] = stage.group.children.filter((part) => part instanceof InstancedMesh) as [
    InstancedMesh,
    InstancedMesh,
  ];
  const placeOf = (mesh: InstancedMesh, index: number) => {
    const matrix = new Matrix4();
    mesh.getMatrixAt(index, matrix);
    return new Vector3().setFromMatrixPosition(matrix);
  };
  return { stage, officers, stars, bubbles, placeOf };
}

describe("the stage of the arrest scene (REQ-061)", () => {
  it("is hidden outside the scene and shares one geometry and one material", () => {
    const { stage, officers } = setup();
    expect(stage.group.visible).toBe(false);
    expect(officers).toHaveLength(MOST_OFFICERS);
    // The contact shade on the ground takes them from here (REQ-079).
    expect(stage.officers).toEqual(officers);
    expect(new Set(officers.map(({ geometry }) => geometry)).size).toBe(1);
    expect(new Set(officers.map(({ material }) => material)).size).toBe(1);
    expect(new Set(officers.map(({ skeleton }) => skeleton)).size).toBe(MOST_OFFICERS);
    expect(new Set(officers.map(({ name }) => name))).toEqual(new Set(["officer"]));
    // They are not all of one height.
    expect(new Set(officers.map(({ scale }) => scale.y)).size).toBeGreaterThan(2);
  });

  it("puts each officer in place and hides those who are not out", () => {
    const { stage, officers } = setup();
    stage.update([somebody(), somebody({ x: 5, shown: false })], somebody(), 0);
    expect(stage.group.visible).toBe(true);
    expect(officers.map(({ visible }) => visible)).toEqual([true, false, false, false]);
    expect(officers[0]?.position.toArray()).toEqual([1, 2, 3]);
    expect(officers[0]?.rotation.y).toBe(0.5);
    stage.update([], undefined, 0);
    expect(stage.group.visible).toBe(false);
  });

  it("shows an officer who is out before the scene, without a figure (REQ-095)", () => {
    const { stage, officers, stars } = setup();
    stage.update([], somebody({ dizzy: true }), 0);
    stage.update([somebody({ x: 8 })], undefined, 0);
    expect([stage.group.visible, stars.visible]).toEqual([true, false]);
    expect(officers.map(({ visible }) => visible)).toEqual([true, false, false, false]);
    expect(officers[0]?.position.x).toBe(8);
  });

  it("lets stars fly round the head of a dizzy figure, also when it sits", () => {
    const { stage, stars, placeOf } = setup();
    stage.update([], somebody(), 0);
    expect(stars.visible).toBe(false);
    stage.update([], somebody({ dizzy: true, heading: 0 }), 0);
    expect([stars.visible, stars.count]).toEqual([true, STARS]);
    const ring = Array.from({ length: STARS }, (_, i) => placeOf(stars, i));
    for (const { x, y, z } of ring) {
      expect(Math.hypot(x - 1, z - 3)).toBeCloseTo(0.3, 5);
      expect(y - 2).toBeGreaterThan(1.75);
      expect(y - 2).toBeLessThan(2);
    }
    stage.update([], somebody({ dizzy: true, heading: 0 }), 0.2);
    expect(placeOf(stars, 0).distanceTo(ring[0] as Vector3)).toBeGreaterThan(0.1);
    const sits = somebody({ dizzy: true, heading: 0 });
    Object.assign(sits.pose.pelvis, { y: 0.12, z: -0.3 });
    stage.update([], sits, 0);
    expect(placeOf(stars, 0).y).toBeCloseTo((ring[0] as Vector3).y - 0.8, 5);
    expect(placeOf(stars, 0).z).toBeCloseTo((ring[0] as Vector3).z - 0.3, 5);
  });

  it("shows the line of each speaker over their head", () => {
    const { stage, bubbles, placeOf } = setup();
    stage.update([somebody(), somebody({ x: 7, line: "Zack!" })], somebody({ line: "Aua!" }), 0);
    expect([bubbles.visible, bubbles.count]).toEqual([true, 2]);
    const row = bubbles.geometry.getAttribute("bubbleRow");
    expect([row.getX(0), row.getX(1)]).toEqual(
      ["Zack!", "Aua!"].map((l) => ARREST_LINES.indexOf(l)),
    );
    expect(placeOf(bubbles, 0).x).toBe(7);
    expect(placeOf(bubbles, 1).y).toBeGreaterThan(4);
    // Officers stand close to the figure, so their bubbles hang above its bubble.
    expect(placeOf(bubbles, 0).y - placeOf(bubbles, 1).y).toBeCloseTo(BUBBLE_LIFT, 5);
    // Nobody who is still in the car speaks.
    stage.update([somebody({ line: "Zack!", shown: false })], somebody(), 0);
    expect(bubbles.visible).toBe(false);
  });
});
