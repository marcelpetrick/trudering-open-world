// SPDX-License-Identifier: GPL-3.0-or-later
import { PerspectiveCamera } from "three";
import { expect, it } from "vitest";
import { createSight } from "../../../src/police/sight";

it("sees a car-sized place inside the view of the camera now, at its ground height", () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 500);
  camera.position.set(0, 51, 0);
  camera.lookAt(0, 51, 100);
  const ground = { y: 50 };
  const sight = createSight([camera], () => ground.y);
  expect(sight.canSee(0, 100)).toBe(true);
  expect(sight.canSee(0, -100)).toBe(false);
  // Beside the view, but the car reaches 3 m into it.
  const edge = 100 * Math.tan(Math.PI / 6);
  expect(sight.canSee(edge + 3, 100)).toBe(true);
  expect(sight.canSee(edge + 4, 100)).toBe(false);
  // Deep below the view.
  ground.y = -200;
  expect(sight.canSee(0, 100)).toBe(false);
  ground.y = 50;

  // The camera turns: the view stays as it was until refresh.
  camera.lookAt(0, 51, -100);
  expect(sight.canSee(0, 100)).toBe(true);
  sight.refresh();
  expect(sight.canSee(0, 100)).toBe(false);
  expect(sight.canSee(0, -100)).toBe(true);
});

it("REQ-104 sees what one of the cameras sees, also of one that comes later", () => {
  const [north, south] = [-100, 100].map((z) => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 500);
    camera.position.set(0, 1, 0);
    camera.lookAt(0, 1, z);
    return camera;
  }) as [PerspectiveCamera, PerspectiveCamera];
  const cameras = [north];
  const sight = createSight(cameras, () => 0);
  const seen = () => [sight.canSee(0, -100), sight.canSee(0, 100), sight.canSee(100, 0)];
  expect(seen()).toEqual([true, false, false]);
  cameras.push(south);
  sight.refresh();
  expect(seen()).toEqual([true, true, false]);
  cameras.pop();
  sight.refresh();
  expect(seen()).toEqual([true, false, false]);
});
