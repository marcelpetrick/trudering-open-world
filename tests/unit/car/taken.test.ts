// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-098: the drawn car of the street that the player drives: the one of the traffic, which rolls,
// steers, brakes, dents and burns, and the police car with its lights.
import {
  Group,
  InstancedMesh,
  type BufferGeometry,
  type InterleavedBufferAttribute,
  type MeshStandardMaterial,
} from "three";
import { describe, expect, it, vi } from "vitest";
import type { CarState } from "../../../src/car/physics";
import { pressSiren, sirenSounds } from "../../../src/car/ownSiren";
import { createTakenModel, rehearseTaken, type TakenCar } from "../../../src/car/taken";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { paintColour, plateOf } from "../../../src/cars/carFleet";
import { carForm } from "../../../src/cars/carForms";
import { PIECE } from "../../../src/cars/carMold";
import { markMovers, MOVER_LAYER } from "../../../src/shadows";

const DT = 1 / 60;
const flat = () => 2;
const state = (over: Partial<CarState> = {}): CarState => ({
  ...{ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 },
  ...over,
});
const take = (over: Partial<TakenCar> = {}) =>
  createTakenModel({ type: 1, colour: 0x2f6aa8, plate: 7, health: 100, ...over });

function meshesOf({ root }: VehicleModel) {
  const meshes: InstancedMesh<BufferGeometry, MeshStandardMaterial>[] = [];
  root.traverse((part) => {
    if (part instanceof InstancedMesh) meshes.push(part as (typeof meshes)[number]);
  });
  return meshes;
}
const carOf = (model: VehicleModel) =>
  meshesOf(model).find(({ name }) => name === "NPC wreck") as InstancedMesh;
const value = (model: VehicleModel, name: string) => {
  const attribute = carOf(model).geometry.getAttribute(name);
  return [attribute.getX(0), attribute.getY(0), attribute.getZ(0), attribute.getW(0)];
};
const points = (model: VehicleModel) =>
  Array.from(carOf(model).geometry.getAttribute("position").array);
/** How far the farthest point of the car is from its place in a new one (m). */
function worst(model: VehicleModel) {
  const whole = points(take());
  return Math.max(...points(model).map((at, i) => Math.abs(at - (whole[i] as number))));
}
const paintOf = (model: VehicleModel) => value(model, "instancePaint").slice(0, 3);
const rgb = (hex: number) => paintColour(hex).toArray().map(Math.fround);

/** A crash of the nose into a wall, 20 m/s, while the car looks along +x at 10, 5. */
const crash = { point: [12, 5], normal: [-1, 0], impactSpeed: 20 } as const;
const there = { x: 10, z: 5, heading: Math.PI / 2 };

describe("REQ-098 the drawn car", () => {
  it("is the car of the traffic: its type, paint and plate, with a driver, in one draw call", () => {
    const model = take();
    model.place(state(), flat, 0);
    expect(meshesOf(model)).toHaveLength(1);
    expect(value(model, "instanceVariant")[0]).toBe(1);
    expect(paintOf(model)).toEqual(rgb(0x2f6aa8));
    expect(value(model, "instancePlate")[0]).toBeCloseTo(plateOf(7), 6);
    expect(value(model, "instanceLamps")).toEqual([0, 0, 0, 1]);
    model.seat(false);
    model.place(state(), flat, 0);
    expect(value(model, "instanceLamps")[3]).toBe(0);
    expect(carOf(model).castShadow).toBe(true);
  });

  it("stands on the ground at its pose, rolls, steers and shows the brake", () => {
    const model = take();
    model.place(state({ ...there, speed: 3, steerAngle: 0.3 }), flat, DT);
    expect(model.root.position.toArray()).toEqual([10, 2, 5]);
    expect(model.root.rotation.y).toBe(Math.PI / 2);
    const [turn, steer] = value(model, "instancePose");
    expect(turn).toBeCloseTo((3 * DT) / model.spec.wheelRadius, 6);
    expect(steer).toBeCloseTo(0.3, 6);
    const drive = { gear: 1, gearTime: 0, shiftTime: 0, rpm: 900, braking: true };
    model.place(state({ ...there, speed: 0, drive }), flat, DT);
    expect(value(model, "instanceLamps")[0]).toBe(1);
    // The nose dives.
    expect(value(model, "instancePose")[2]).toBeGreaterThan(0);
  });

  it("follows a slope with its wheels", () => {
    const model = take();
    model.place(state(), (_, z) => 0.1 * z, 0);
    const car = carOf(model).parent;
    expect(car?.rotation.x).toBeCloseTo(-Math.atan(0.1), 3);
    expect(value(model, "instancePose")[2]).toBe(0);
  });

  it("drops the shade below it while it flies, and has it again on the road", () => {
    const model = take();
    const shade = () => {
      const { index, drawRange } = carOf(model).geometry;
      const { pieces } = carForm(1, 0);
      const drawn = Array.from(index?.array.slice(0, drawRange.count) ?? []);
      return drawn.some((corner) => pieces[corner] === PIECE.ground);
    };
    model.place(state(), flat, DT);
    expect(shade()).toBe(true);
    const flight = { y: 3, climb: 1, above: 1, top: 1, seconds: 0.2, length: 3 };
    model.place(state({ speed: 15, flight }), flat, DT);
    expect(shade()).toBe(false);
    model.place(state(), flat, 0.5);
    expect(shade()).toBe(true);
  });

  it("gets a dent, which the repair takes out bit by bit and then for good", () => {
    const model = take();
    model.place(state(there), flat, 0);
    expect(worst(model)).toBe(0);
    model.dent(there, crash);
    model.place(state(there), flat, DT);
    const deep = worst(model);
    expect(deep).toBeGreaterThan(0.2);
    expect(model.wear.originals.size).toBe(1);
    model.restore(0);
    model.place(state(there), flat, DT);
    expect(worst(model)).toBe(deep);
    model.restore(0.5);
    model.place(state(there), flat, DT);
    expect(worst(model)).toBeLessThan(0.8 * deep);
    expect(worst(model)).toBeGreaterThan(0);
    model.restore(1);
    expect(worst(model)).toBe(0);
    expect(model.wear.originals.size).toBe(0);
  });

  it("gets darker with the damage, burns out, and has its paint again after the repair", () => {
    const model = take({ colour: 0xeff0ee });
    const light = paintOf(model)[0] as number;
    model.showDamage({ health: 50, contacts: new Map() }, DT);
    const sooty = paintOf(model)[0] as number;
    expect(sooty).toBeLessThan(light);
    model.burn();
    const burnt = paintOf(model)[0] as number;
    expect(burnt).toBeLessThan(0.01);
    model.repair();
    expect(paintOf(model)).toEqual(rgb(0xeff0ee));
    model.paint(0x9d1c20);
    expect(paintOf(model)).toEqual(rgb(0x9d1c20));
  });

  it("is burnt with no health left, and gets a new paint only when the soot changes", () => {
    const model = take({ colour: 0xeff0ee });
    const changes = () =>
      (carOf(model).geometry.getAttribute("instancePaint") as InterleavedBufferAttribute).data
        .version;
    const damaged = (health: number) => {
      model.showDamage({ health, contacts: new Map() }, DT);
      return changes();
    };
    const first = damaged(50);
    expect(damaged(50)).toBe(first);
    expect(damaged(0)).toBeGreaterThan(first);
    const burnt = paintOf(model);
    expect(burnt[0]).toBeLessThan(0.01);
    model.repair();
    model.burn();
    expect(paintOf(model)).toEqual(burnt);
  });

  it("is a whole hatchback for a type that is not there", () => {
    const model = take({ type: 99 });
    expect(model.spec.taken).toBe(0);
    expect(value(model, "instanceVariant")[0]).toBe(0);
    expect(points(model)).toEqual(points(take({ type: 0 })));
  });

  it("stays on the layer of the moving shadows after the repair", () => {
    const model = take();
    markMovers(model.root);
    model.repair();
    expect(carOf(model).layers.mask).toBe(1 << MOVER_LAYER);
  });

  it("has no decal, whatever is chosen", () => {
    const { decals } = take().wear;
    decals.show("hearts");
    expect(decals.shown).toBe("none");
  });

  it("frees its meshes at the end", () => {
    const model = take({ type: "police" });
    const freed = vi.fn();
    const meshes = meshesOf(model);
    for (const { geometry, material } of meshes) {
      geometry.addEventListener("dispose", freed);
      material.addEventListener("dispose", freed);
    }
    model.dispose?.();
    expect(meshes).toHaveLength(3);
    expect(freed).toHaveBeenCalledTimes(6);
  });
});

describe("REQ-098 the shadow of a taken car", () => {
  it("has one shader for all cars, which stays when a car goes or gets a new mesh", () => {
    const [first, second] = [take(), take({ type: "police" })];
    const shadow = carOf(first).customDepthMaterial;
    expect(shadow).toBeDefined();
    expect(carOf(second).customDepthMaterial).toBe(shadow);
    const freed = vi.fn();
    shadow?.addEventListener("dispose", freed);
    second.repair();
    expect(carOf(second).customDepthMaterial).toBe(shadow);
    second.dispose?.();
    expect(freed).not.toHaveBeenCalled();
  });

  it("is drawn once deep below the ground while the game loads, and leaves nothing behind", () => {
    const scene = new Group();
    const undo = rehearseTaken(scene);
    const mesh = scene.getObjectByName("NPC wreck") as InstancedMesh;
    expect([mesh.castShadow, mesh.frustumCulled]).toEqual([true, false]);
    expect(scene.children[0]?.position.y).toBeLessThan(-50);
    const freed = vi.fn();
    mesh.geometry.addEventListener("dispose", freed);
    undo();
    expect(scene.children).toEqual([]);
    expect(freed).toHaveBeenCalledOnce();
  });
});

describe("REQ-098 the police car", () => {
  const lit = (model: VehicleModel) =>
    meshesOf(model)
      .filter(({ name }) => name === "blue light")
      .map(({ material }) => material.emissiveIntensity);

  it("flashes its two lights in turn while the siren is on", () => {
    const model = take({ type: "police" });
    model.place(state(), flat, DT);
    expect(lit(model)).toEqual([0, 0]);
    expect(pressSiren(model)).toBe(true);
    model.place(state(), flat, DT);
    expect(lit(model)).toEqual([2, 0]);
    model.place(state(), flat, 0.35);
    expect(lit(model)).toEqual([0, 2]);
    pressSiren(model);
    model.place(state(), flat, DT);
    expect(lit(model)).toEqual([0, 0]);
  });

  it("ends its siren when nobody drives it, and it does not come back alone", () => {
    const model = take({ type: "police" });
    pressSiren(model);
    expect(sirenSounds(model, true)).toBe(true);
    expect(sirenSounds(model, false)).toBe(false);
    expect(sirenSounds(model, true)).toBe(false);
  });

  it("is dark in the same picture in which the player gets out", () => {
    const model = take({ type: "police" });
    pressSiren(model);
    model.place(state(), flat, DT);
    model.seat(true);
    expect([model.siren?.on, lit(model)]).toEqual([true, [2, 0]]);
    model.seat(false);
    expect([model.siren?.on, lit(model)]).toEqual([false, [0, 0]]);
  });

  it("is the only one with a siren", () => {
    const model = take();
    expect([pressSiren(model), sirenSounds(model, true)]).toEqual([false, false]);
  });
});
