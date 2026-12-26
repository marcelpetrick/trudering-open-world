// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: the tyres of a pushed car leave marks on the road, in one mesh of a fixed size.
import { Group, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { createBody, type Body } from "../../../src/cars/flight";
import { MARK_SECONDS, MOST_MARKS, createSkidMarks } from "../../../src/npc/skidMarks";

const shape = CAR_SHAPES[1] as (typeof CAR_SHAPES)[number];
const DT = 1 / 60;

/** A car that slides to the left (+x) at `speed` m/s, facing +z. */
function slider(speed = 6) {
  const body = createBody({ x: 0, z: 0, heading: 0, speed: 0 }, shape, 1);
  body.vx = speed;
  const parent = new Group();
  const marks = createSkidMarks(parent, () => 1);
  const slide = (seconds: number, id = 5) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      body.x += body.vx * DT;
      marks.step(DT, [{ id, body }]);
    }
  };
  return { body, marks, slide, parent };
}

describe("REQ-068 skid marks", () => {
  it("are seen from above, just over the ground, under each wheel", () => {
    const { marks, slide, parent } = slider();
    slide(0.5);
    // 3 m in pieces of 0.35 to 0.45 m, for each of the four wheels.
    expect(marks.count).toBeGreaterThanOrEqual(4 * 6);
    expect(marks.count).toBeLessThanOrEqual(4 * 9);
    expect(marks.mesh.visible).toBe(true);
    parent.updateMatrixWorld(true);
    const axle = shape.length / 2 - 0.78;
    for (const z of [axle, -axle]) {
      const ray = new Raycaster(new Vector3(1.5, 5, z), new Vector3(0, -1, 0));
      const [hit] = ray.intersectObject(marks.mesh);
      expect(hit?.point.y).toBeCloseTo(1.025, 5);
    }
    // Not between the axles.
    expect(
      new Raycaster(new Vector3(1.5, 5, 0), new Vector3(0, -1, 0)).intersectObject(marks.mesh),
    ).toEqual([]);
  });

  it("only a car that slides on its wheels leaves them", () => {
    const still = (change: Partial<Body>) => {
      const { body, marks, slide } = slider();
      Object.assign(body, change);
      slide(0.5);
      return marks.count;
    };
    expect(still({})).toBeGreaterThan(0);
    expect(still({ vx: 1.5 })).toBe(0);
    expect(still({ resting: true })).toBe(0);
    expect(still({ face: "roof" })).toBe(0);
    expect(still({ y: 1.2 + shape.height / 2 })).toBe(0);
  });

  it("a car that is gone or stands starts new marks, without a line from the old ones", () => {
    const { body, marks, slide } = slider();
    slide(0.5);
    const before = marks.count;
    marks.step(DT, []);
    body.x += 50;
    marks.step(DT, [{ id: 5, body }]);
    expect(marks.count).toBe(before);
  });

  it("takes the oldest marks again when all are used, and hides the mesh after a minute", () => {
    const { marks, slide } = slider(20);
    slide(12);
    expect(marks.count).toBe(MOST_MARKS);
    expect(marks.mesh.geometry.drawRange.count).toBe(6 * MOST_MARKS);
    const { time } = marks.mesh.material.uniforms;
    expect(time?.value).toBeCloseTo(12, 1);
    marks.step(MARK_SECONDS - 1, []);
    expect(marks.mesh.visible).toBe(true);
    marks.step(2, []);
    expect(marks.mesh.visible).toBe(false);
  });
});
