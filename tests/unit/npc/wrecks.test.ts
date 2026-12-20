// SPDX-License-Identifier: GPL-3.0-or-later
import { BufferAttribute, Group, Mesh } from "three";
import { describe, expect, it } from "vitest";
import type { TrafficCar } from "../../../src/npc/traffic";
import { createWrecks, type NpcCrash } from "../../../src/npc/wrecks";

function car(id: number): TrafficCar {
  return {
    id,
    lane: 0,
    s: 0,
    speed: 5,
    route: [],
    variant: id % 4,
    paint: 0x3366aa,
    waited: 0,
    stalled: 0,
    state: "drive",
    shift: 0,
    drift: 0,
    blocked: 0,
    blockedByPlayer: 0,
    honked: false,
    honking: 0,
  };
}

const crash: NpcCrash = { kind: "car", point: [0, 2.2], normal: [0, 1], impactSpeed: 8 };
const pose = { x: 0, z: 0, heading: 0 };

describe("NPC wrecks", () => {
  it("makes room for a new wreck by taking the one out of view longest", () => {
    const parent = new Group();
    const wrecks = createWrecks(parent, new Mesh(), 2);
    expect(wrecks.hit(car(1), pose, 0, crash)).toBeUndefined();
    expect(wrecks.hit(car(2), pose, 0, crash)).toBeUndefined();
    const [, newer] = parent.children;
    // The newer wreck is out of view, the older one in view.
    wrecks.update(
      0.5,
      (mesh) => mesh !== newer,
      () => true,
    );
    expect(wrecks.hit(car(3), pose, 0, crash)).toBe(2);
    expect([wrecks.has(1), wrecks.has(2), wrecks.has(3)]).toEqual([true, false, true]);
    expect(parent.children).toHaveLength(2);
    expect(parent.children).not.toContain(newer);
    // Hitting a wreck again takes nothing away.
    expect(wrecks.hit(car(3), pose, 0, crash)).toBeUndefined();
    expect(wrecks.size).toBe(2);
  });

  it("dents the body inwards, towards the car centre, at the contact", () => {
    // The player's car hits the front: the normal points from the NPC car to the player.
    const positions = (impactSpeed: number) => {
      const parent = new Group();
      createWrecks(parent, new Mesh(), 2).hit(car(1), pose, 0, { ...crash, impactSpeed });
      const mesh = parent.children[0] as Mesh;
      return (mesh.geometry.getAttribute("position") as BufferAttribute).array;
    };
    const before = positions(0);
    const after = positions(8);
    let moved = 0;
    let along = 0;
    for (let i = 0; i < before.length; i += 3) {
      const shift = Math.hypot(
        (after[i] ?? 0) - (before[i] ?? 0),
        (after[i + 1] ?? 0) - (before[i + 1] ?? 0),
        (after[i + 2] ?? 0) - (before[i + 2] ?? 0),
      );
      if (shift > moved) {
        moved = shift;
        along = (after[i + 2] ?? 0) - (before[i + 2] ?? 0);
      }
    }
    expect(moved).toBeGreaterThan(0.05);
    // The front is at +z, so inwards is towards -z.
    expect(along).toBeLessThan(0);
  });
});

it("shatters only the impacted glass pane of a traffic wreck", () => {
  const parent = new Group();
  const wrecks = createWrecks(parent, new Mesh());
  const traffic = car(1);
  wrecks.hit(traffic, pose, 0, { ...crash, impactSpeed: 15 / 3.6 });
  const mesh = parent.children[0] as Mesh;
  expect(mesh.geometry.index).toBeNull();
  wrecks.hit(traffic, pose, 0, { ...crash, impactSpeed: 15 / 3.6 });
  const pane = mesh.geometry.getAttribute("pane");
  expect(mesh.geometry.index?.count).toBeLessThan(pane.count);
  expect(
    new Set(Array.from(mesh.geometry.index?.array ?? [], (index) => pane.getX(index))),
  ).toEqual(new Set([0, 2, 3, 4]));
});
