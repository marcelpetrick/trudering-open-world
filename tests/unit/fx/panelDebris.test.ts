// SPDX-License-Identifier: GPL-3.0-or-later
import { BoxGeometry, Group, Mesh } from "three";
import { assert, expect, test } from "vitest";
import { createPanelDebris } from "../../../src/fx/panelDebris";

test("detached panels fall, bounce, settle, and live for thirty seconds with a FIFO cap", () => {
  const world = new Group();
  const debris = createPanelDebris(world, () => 0);
  const hinge = new Group();
  const panel = new Mesh(new BoxGeometry(0.1, 0.5, 0.9));
  hinge.position.y = 1;
  hinge.add(panel);
  const car = { heading: 0, speed: 10, x: -1, z: 0 };

  debris.detach("frontLeft", hinge, car);
  expect(debris.count).toBe(1);
  const copy = world.children[1];
  assert(copy);
  expect(copy.position.y).toBe(1);
  debris.step(0.3);
  expect(copy.position.y).toBeLessThan(1);
  let rose = false;
  for (let i = 0; i < 120; i++) {
    const y = copy.position.y;
    debris.step(1 / 60);
    if (i > 12 && copy.position.y > y) rose = true;
  }
  expect(rose).toBe(true);
  expect(copy.position.y).toBeCloseTo(0.065);
  debris.step(27.69);
  expect(debris.count).toBe(1);
  debris.step(0.02);
  expect(debris.count).toBe(0);
  debris.detach("frontLeft", hinge, car);
  for (let i = 0; i < 11; i++) debris.detach("bonnet", hinge, car);
  expect(world.children.map(({ name }) => name)).toContain("frontLeft debris");
  debris.detach("bonnet", hinge, car);
  expect(debris.count).toBe(12);
  expect(world.children.map(({ name }) => name)).not.toContain("frontLeft debris");

  debris.shatter(panel, car);
  expect(debris.shards).toBe(18);
  debris.step(2.1);
  expect(debris.shards).toBe(0);
});
