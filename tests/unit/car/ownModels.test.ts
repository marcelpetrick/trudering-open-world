// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: a vehicle of its own for a second player. Two red cars exist at once, one of them in blue,
// and what happens to one never shows on the other.
import {
  Group,
  Mesh,
  type BufferAttribute,
  type BufferGeometry,
  type MeshStandardMaterial,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { CLEAN_WEAR } from "../../../src/car/damage";
import { createOwnModels } from "../../../src/car/ownModels";
import type { CarState } from "../../../src/car/physics";
import { newCarSession } from "../../../src/car/session";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { createVehicleModel, EARLY_VEHICLES } from "../../../src/car/vehicles";
import { MOVER_LAYER } from "../../../src/shadows";

const flat = () => 0;
const PLACE = { x: 5, z: -3, heading: 0.4 };

/** Everything that is drawn of a vehicle, in one text: its places, its points and its paint. */
function lookOf({ root }: VehicleModel): string {
  root.updateMatrixWorld(true);
  const parts: unknown[] = [];
  root.traverse((object) => {
    parts.push(object.visible, object.matrixWorld.elements);
    if (!(object instanceof Mesh)) return;
    const { attributes } = object.geometry as BufferGeometry;
    const position = attributes.position as BufferAttribute | undefined;
    const materials = [object.material].flat() as MeshStandardMaterial[];
    parts.push([...(position?.array ?? [])]);
    parts.push(materials.map(({ color, roughness }) => [color.getHex(), roughness]));
  });
  return JSON.stringify(parts);
}

function setup() {
  const group = new Group();
  const seen: number[] = [];
  const compile = vi.fn(() => {
    seen.push(group.children.length);
    return Promise.resolve();
  });
  const models = createOwnModels({ group, compile, heightAt: flat });
  return { group, compile, seen, models };
}

describe("a vehicle of its own", () => {
  it("stands whole and in its colour at the place, and stays that of its player", async () => {
    const { group, compile, seen, models } = setup();
    const { vehicle, session, keeps } = await models.make(1, "hatchback", "blue", PLACE);
    expect(session).toEqual(newCarSession(PLACE));
    expect(keeps).toBe(vehicle);
    expect(group.children).toEqual([vehicle.root]);
    expect(vehicle.root.layers.mask).toBe(1 << MOVER_LAYER);
    expect(vehicle.root.position.x).toBeCloseTo(5, 6);
    expect(vehicle.root.position.z).toBeCloseTo(-3, 6);
    expect(vehicle.wear.looks[0]?.material.color.getHex()).toBe(0x1746c8);
    // Its shaders are there before the picture shows it.
    expect(seen).toEqual([0]);
    expect(compile).toHaveBeenCalledExactlyOnceWith(vehicle.root);
  });

  it("is the same one for the next race, as new, and another one for each player", async () => {
    const { group, compile, models } = setup();
    const { vehicle } = await models.make(1, "hatchback", "blue", PLACE);
    const fresh = lookOf(vehicle);
    vehicle.burn();
    expect(lookOf(vehicle)).not.toBe(fresh);
    const again = await models.make(1, "hatchback", "blue", PLACE);
    expect(again.vehicle === vehicle).toBe(true);
    expect(lookOf(vehicle) === fresh).toBe(true);
    expect(compile).toHaveBeenCalledOnce();
    const other = await models.make(2, "hatchback", "yellow", PLACE);
    expect(other.vehicle === vehicle).toBe(false);
    expect(group.children).toHaveLength(2);
  });
});

describe("two vehicles of one kind", () => {
  it.each(EARLY_VEHICLES)("%s: the drive, the dents, the paint and the fire of one", async (id) => {
    const red = createVehicleModel(id);
    const { vehicle: blue } = await setup().models.make(1, id, "blue", PLACE);
    let car: CarState = newCarSession(PLACE).car;
    red.place(car, flat, 1 / 60);
    const before = lookOf(red);
    const still = lookOf(blue);
    const crash = { point: [5, -1], normal: [0, -1], impactSpeed: 15 } as const;
    for (let step = 0; step < 60; step++) {
      car = { ...car, x: car.x + 0.2, speed: 12, steerAngle: 0.3 };
      blue.ride?.(car, () => 0.1 * Math.sin(step));
      blue.place(car, () => 0.1 * Math.sin(step), 1 / 60);
    }
    blue.dent(car, crash);
    const { damage } = newCarSession(PLACE);
    const wear = { ...CLEAN_WEAR, panels: { frontBumper: { dent: 1, hinge: 0.6 } } };
    blue.showDamage({ ...damage, health: 20, wear }, 1 / 60);
    blue.seat(true);
    expect(lookOf(blue) === still).toBe(false);
    expect(lookOf(red) === before).toBe(true);
    // The first one goes on from where it was: wheels, springs and dents are its own.
    blue.burn();
    red.place(newCarSession(PLACE).car, flat, 0);
    expect(lookOf(red) === before).toBe(true);
  });
});
