// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: the red cars, the buggies and the buses of the traffic: two draw calls for each type in view.
import { Group, InstancedMesh, Matrix4, type Material, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import { paintColour, STILL } from "../../../src/cars/carFleet";
import { BUGGY, BUS, RED_CAR as RED } from "../../../src/cars/carShapes";
import { createMenuCars } from "../../../src/cars/menuCars";
import { instanceValues } from "../npc/fixtures";
import { smallForms } from "./menuForms";

const at = { x: 10, y: 1, z: 20, heading: Math.PI / 2 };

function cars(...types: number[]) {
  const parent = new Group();
  const fleet = createMenuCars(parent, 3);
  for (const type of types) fleet.add(type, smallForms());
  const named = (name: string) => parent.getObjectByName(name) as InstancedMesh;
  /** One picture with these vehicles: the type and the distance (m). */
  const draw = (...all: [id: number, type: number, distance: number][]) => {
    fleet.begin();
    for (const [id, variant, distance] of all)
      fleet.put({ id, variant, paint: 0x336699 }, at, STILL, distance);
    fleet.end();
    return parent.children.flatMap((mesh) =>
      mesh.visible ? [`${mesh.name}: ${named(mesh.name).count}`] : [],
    );
  };
  return { parent, fleet, named, draw };
}

describe("REQ-103 the menu's vehicles in the traffic", () => {
  it("cost no draw call without one in view, and one for each type and level else", () => {
    const { draw, parent } = cars(RED, BUGGY, BUS);
    expect(parent.children).toHaveLength(6);
    expect(draw()).toEqual([]);
    expect(draw([1, RED, 5], [2, RED, 8], [3, BUS, 100])).toEqual([
      "NPC red car 0: 2",
      "NPC school bus 1: 1",
    ]);
    expect(draw([1, RED, 5], [2, RED, 90], [3, BUGGY, 5])).toEqual([
      ...["NPC red car 0: 1", "NPC red car 1: 1", "NPC buggy 0: 1"],
    ]);
    expect(draw()).toEqual([]);
  });

  it("change their level with the distance to their end, not to their middle", () => {
    const { draw } = cars(RED, BUS);
    // The end of a bus is 3 m nearer than that of a car.
    expect(draw([1, RED, 21], [2, BUS, 21])).toEqual(["NPC red car 1: 1", "NPC school bus 0: 1"]);
    expect(draw([2, BUS, 24])).toEqual(["NPC school bus 1: 1"]);
    // Just within the limit it stays as it was, so that it does not flicker.
    expect(draw([2, BUS, 22])).toEqual(["NPC school bus 1: 1"]);
    expect(draw([2, BUS, 19])).toEqual(["NPC school bus 0: 1"]);
  });

  it("show their type, paint, pose and harm where they are", () => {
    const { fleet, named } = cars(BUGGY);
    const pose = { ...STILL, turn: 1, steer: 0.5, pitch: 0.25, roll: 0.125 };
    Object.assign(pose, { brake: 1, left: 0, right: 1, driver: 2 });
    fleet.begin();
    fleet.put({ id: 1, variant: BUGGY, paint: 0x336699 }, at, pose, 5);
    const lies = new Matrix4().makeRotationZ(1).setPosition(4, 5, 6);
    const harm = { wear: 0.75, broken: 256, left: [1, 0.5, 0.25, 0.125] } as const;
    fleet.put({ id: 2, variant: BUGGY, paint: 0x336699 }, lies, STILL, 5, harm);
    fleet.end();
    const mesh = named("NPC buggy 0");
    const place = new Matrix4();
    mesh.getMatrixAt(0, place);
    const stands = new Matrix4().makeRotationY(at.heading).setPosition(at.x, at.y, at.z);
    place.elements.forEach((value, i) => expect(value).toBeCloseTo(stands.elements[i] ?? NaN, 6));
    mesh.getMatrixAt(1, place);
    place.elements.forEach((value, i) => expect(value).toBeCloseTo(lies.elements[i] ?? NaN, 6));
    const { r, g, b } = paintColour(0x336699);
    expect(instanceValues(mesh, "instancePose")).toEqual([1, 0.5, 0.25, 0.125]);
    expect(instanceValues(mesh, "instanceLamps")).toEqual([1, 0, 1, 2]);
    const read = (name: string, slot: number, size: number) => {
      const attribute = mesh.geometry.getAttribute(name);
      return [attribute.getX(slot), attribute.getY(slot), attribute.getZ(slot)].slice(0, size);
    };
    expect(read("instanceVariant", 0, 1)).toEqual([BUGGY]);
    expect(read("instancePaint", 0, 3)).toEqual([r, g, b].map(Math.fround));
    expect(read("instanceHarm", 0, 2)).toEqual([0, 0]);
    expect(read("instanceHarm", 1, 2)).toEqual([0.75, 256]);
    // How much of its height it keeps from the rear to the front (REQ-082).
    expect(instanceValues(mesh, "instanceLeft")).toEqual([1, 1, 1, 1]);
    expect(instanceValues(mesh, "instanceLeft", 1)).toEqual([1, 0.5, 0.25, 0.125]);
  });

  it("are there once their form is, and only the first form counts", () => {
    const { fleet, parent, named } = cars();
    expect(fleet.has(RED)).toBe(false);
    fleet.add(RED, smallForms());
    const mesh = named("NPC red car 0");
    fleet.add(RED, smallForms());
    expect(fleet.has(RED)).toBe(true);
    expect(parent.children).toHaveLength(2);
    expect(named("NPC red car 0")).toBe(mesh);
    expect([mesh.visible, mesh.frustumCulled, mesh.castShadow]).toEqual([false, false, false]);
  });

  it("have the material that comes with their form, one for each level (REQ-073)", () => {
    const { parent } = cars(BUS);
    const meshes = parent.children as (Object3D & { material: Material })[];
    expect(meshes.map(({ material }) => material.name)).toEqual(["near", "far"]);
  });

  it("leave nothing behind, and the forms serve the next traffic (REQ-080)", () => {
    const parent = new Group();
    const [first, forms] = [createMenuCars(parent, 2), smallForms()];
    const freed = vi.fn();
    forms.near.addEventListener("dispose", freed);
    first.add(BUS, forms);
    const mesh = parent.children[0] as InstancedMesh;
    const gone = [mesh.geometry, mesh.material as never as typeof mesh.geometry].map((thing) => {
      const listener = vi.fn();
      thing.addEventListener("dispose", listener);
      return listener;
    });
    first.dispose();
    expect(parent.children).toEqual([]);
    expect(first.has(BUS)).toBe(false);
    for (const listener of gone) expect(listener).toHaveBeenCalledOnce();
    expect(freed).not.toHaveBeenCalled();
    const next = createMenuCars(parent, 2);
    next.add(BUS, forms);
    const again = parent.children[0] as InstancedMesh;
    expect(again.geometry.getAttribute("position")).toBe(forms.near.getAttribute("position"));
  });
});
