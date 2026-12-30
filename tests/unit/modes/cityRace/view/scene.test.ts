// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the arches and the two arrows in the city: each racer sees the way to their own next gate.
import { PerspectiveCamera, type Object3D } from "three";
import { expect, it, vi } from "vitest";
import { redHatchback } from "../../../../../src/car/spec";
import { ARROW_ABOVE } from "../../../../../src/modes/cityRace/view/arrow";
import { openScene, roofOf } from "../../../../../src/modes/cityRace/view/scene";
import type { View } from "../../../../../src/views/view";
import { DRIVING, flatPerson } from "../../../players/people";

const GATES = [0, 60].map((z) => ({ x: 0, z, heading: 0, width: 8 }));

function setup() {
  const groups: Object3D[] = [];
  const scene = openScene({
    ...{ gates: GATES, groundAt: () => 0, night: () => true },
    join: (group) => {
      groups.push(group);
      return vi.fn();
    },
  });
  const [group] = groups as [Object3D];
  const arrows = group.children.filter(({ name }) => name === "city race arrow");
  const view = { camera: new PerspectiveCamera() } as unknown as View;
  return { scene, groups, arrows, view };
}

it("the arrow stands over the vehicle, or over the head of who walks", () => {
  const { person, play } = flatPerson();
  person.walkerFrame.y = 2;
  expect(roofOf(person)).toEqual({ x: 20, y: 3.75, z: 5 });
  play.mode = DRIVING;
  play.vehicle.root.position.set(1, 2, 3);
  expect(roofOf(person)).toEqual({ x: 1, y: 2 + redHatchback.height, z: 3 });
});

it("each racer has an arrow that only their view shows, to their next gate", () => {
  const { scene, groups, arrows, view } = setup();
  const { person } = flatPerson(1);
  expect([groups.length, arrows.length]).toEqual([1, 2]);
  const [red, blue] = arrows as [Object3D, Object3D];
  scene.point(1, person, view, 1);
  expect(blue.position.toArray()).toEqual([20, roofOf(person).y + ARROW_ABOVE, 5]);
  expect(red.position.toArray()).toEqual([0, 0, 0]);
  const mask = ({ children }: Object3D) => children[0]?.layers.mask ?? 0;
  const { layers } = view.camera;
  expect([(layers.mask & mask(blue)) !== 0, (layers.mask & mask(red)) !== 0]).toEqual([
    true,
    false,
  ]);
  // It glows at night.
  expect(blue.children.map(({ visible }) => visible)).toEqual([true, true]);
  scene.point(1, person, view, undefined);
  expect(blue.visible).toBe(false);
  // A view of nobody who races has no arrow.
  expect(() => {
    scene.point(5, person, view, 0);
  }).not.toThrow();
});

it("the lamps of the arches follow the racers", () => {
  const { scene } = setup();
  expect(() => {
    scene.light([1, undefined]);
  }).not.toThrow();
});
