// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: the engine of a car that was hit hard on its front steams, in one points cloud.
import { Group, PerspectiveCamera, type Vector2, type Vector4, type WebGLRenderer } from "three";
import { describe, expect, it } from "vitest";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { createBody } from "../../../src/cars/flight";
import { MOST_PUFFS, createSteam } from "../../../src/npc/steam";
import { fovIn } from "../../../src/views/list";
import { WHOLE, stacked, type Rectangle } from "../../../src/views/view";

const shape = CAR_SHAPES[1] as (typeof CAR_SHAPES)[number];
const body = createBody({ x: 10, z: 20, heading: 0, speed: 0 }, shape, 0);
const DT = 1 / 60;

function run(steam: number, seconds: number, cars = 1) {
  const cloud = createSteam(new Group());
  const hot = Array.from({ length: cars }, () => ({ body, steam }));
  for (let t = 0; t < seconds - 1e-9; t += DT) cloud.step(DT, hot);
  return cloud;
}

describe("REQ-068 steam", () => {
  it("rises from the front of the car, the more the harder the hit", () => {
    const cloud = run(1, 1);
    expect(cloud.count).toBeGreaterThanOrEqual(21);
    expect(cloud.count).toBeLessThanOrEqual(22);
    expect(run(0.5, 1).count).toBeLessThanOrEqual(11);
    expect(cloud.points.visible).toBe(true);
    const position = cloud.points.geometry.getAttribute("position");
    for (let i = 0; i < cloud.count; i++) {
      expect(Math.abs(position.getX(i) - 10)).toBeLessThan(1);
      expect(position.getZ(i)).toBeGreaterThan(20.4);
      expect(position.getY(i)).toBeGreaterThan(0.5);
    }
    expect(cloud.points.geometry.drawRange.count).toBe(cloud.count);
  });

  it("a car with little or no damage does not steam, and the cloud goes away", () => {
    const none = run(0.09, 1);
    expect([none.count, none.points.visible]).toEqual([0, false]);
    const cloud = run(1, 1);
    for (let t = 0; t < 4; t += DT) cloud.step(DT, []);
    expect([cloud.count, cloud.points.visible]).toEqual([0, false]);
  });

  it("never has more puffs than its buffer holds", () => {
    expect(run(1, 4, 10).count).toBe(MOST_PUFFS);
  });

  /** Pixels per metre in this part of a canvas of 800 × 600 with a lens of 90 degrees. */
  function scaleIn(part: Rectangle) {
    const { points } = run(1, 0.1);
    const renderer = {
      getDrawingBufferSize: (size: Vector2) => size.set(800, 600),
      getCurrentViewport: (box: Vector4) =>
        box.set(0, 600 * (1 - part.top - part.height), 800, 600 * part.height),
    } as unknown as WebGLRenderer;
    const camera = new PerspectiveCamera(fovIn(90, part));
    points.onBeforeRender(
      renderer,
      new Group() as never,
      camera,
      points.geometry,
      points.material,
      new Group(),
    );
    return points.material.uniforms.scale?.value as number;
  }

  it("draws the puffs in metres, for any height of the picture", () => {
    expect(scaleIn(WHOLE)).toBeCloseTo(300, 6);
  });

  it("REQ-104 draws them as large in half a canvas, which shows a cut of the same picture", () => {
    for (const half of stacked(2)) expect(scaleIn(half)).toBeCloseTo(300, 6);
  });
});
