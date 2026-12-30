// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: a frame of the street costs what comes into view, not what stands in the district.
import {
  InstancedBufferAttribute,
  InstancedMesh,
  InterleavedBufferAttribute,
  Matrix4,
  PerspectiveCamera,
  Vector3,
  type TypedArray,
} from "three";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { CAR_SHAPES, type CarShape } from "../../../src/cars/carShapes";
import { createBody } from "../../../src/cars/flight";
import type { Wreck } from "../../../src/cars/pileup";
import { createStreetLife, parseStreetLife } from "../../../src/street";
import { createPacking, type Packed, type Sight } from "../../../src/street/packing";
import { variantAt } from "../../../src/street/parkedCars";
import type { SlotBuffer } from "../../../src/uploadSlots";
import { flatPress } from "../npc/fixtures";
import { fakeCanvas } from "./fakeCanvas";

/** A street of 1.2 km along x with lamps, lights, bins and parked cars. */
const data = parseStreetLife({
  lamps: Array.from({ length: 60 }, (_, i) => [i * 20 - 600, 6, 0]),
  bins: Array.from({ length: 40 }, (_, i) => [i * 30 - 600, -5]),
  signals: Array.from({ length: 12 }, (_, i) => ({
    ...{ x: i * 100 - 600, z: 4, heading: i, kind: "car", group: i % 2 },
  })),
  parkedCars: Array.from({ length: 80 }, (_, i) => [i * 15 - 600, 9, 0]),
});
const street = () => createStreetLife(data, { terrain: () => 0 }, fakeCanvas());
/** The parked car in row 24, flat, 2 m beside its place; without room for a shape of its own. */
function shovedCar(): Wreck {
  const variant = variantAt(24);
  const pose = { x: 24 * 15 - 600, z: 11, heading: Math.PI / 2, speed: 0 };
  return {
    ...{ id: 24, variant, paint: 0, startX: 0, startZ: 0, unseen: 0, hitAt: 0 },
    body: createBody(pose, CAR_SHAPES[variant] as CarShape, 0),
    press: flatPress(variant),
  };
}
const NAMES = [
  ...["Street lamps", "Lights", "Bins", "Signals (car)"],
  ...["Parked cars 0", "Parked cars 1"],
];
const meshesOf = (life: ReturnType<typeof street>) =>
  NAMES.map((name) => life.group.getObjectByName(name) as InstancedMesh);

/** Every buffer with numbers of the instances of a mesh; attributes can share one (REQ-077). */
const buffersOf = (mesh: InstancedMesh): SlotBuffer[] => {
  const all = [mesh.instanceMatrix, mesh.instanceColor, ...Object.values(mesh.geometry.attributes)];
  return [
    ...new Set(
      all.flatMap((one): SlotBuffer[] => {
        if (one instanceof InterleavedBufferAttribute) return [one.data];
        return one instanceof InstancedBufferAttribute ? [one] : [];
      }),
    ),
  ];
};
const sizeOf = (buffer: SlotBuffer) => ("stride" in buffer ? buffer.stride : buffer.itemSize);

/** What the graphics card holds of each buffer. */
const card = new WeakMap<SlotBuffer, { version: number; array: TypedArray }>();
/**
 * Sends to the card what three.js would send since the last call: the marked ranges, or all without
 * marks. Returns the number of slots.
 */
function uploaded(life: ReturnType<typeof street>) {
  let slots = 0;
  for (const buffer of meshesOf(life).flatMap(buffersOf)) {
    const { array, version, updateRanges } = buffer;
    const held = card.get(buffer);
    if (!held || updateRanges.length === 0) {
      if (held?.version !== version) slots += buffer.count;
      card.set(buffer, { version, array: held?.version === version ? held.array : array.slice() });
    } else {
      for (const { start, count } of updateRanges) {
        held.array.set(array.subarray(start, start + count), start);
        slots += count / sizeOf(buffer);
      }
      held.version = version;
    }
    buffer.clearUpdateRanges();
  }
  return slots;
}

/** The numbers of an instance in each buffer, as the card holds them. */
const slotOf = (mesh: InstancedMesh, slot: number) =>
  buffersOf(mesh).map((buffer) => {
    const size = sizeOf(buffer);
    return [...(card.get(buffer)?.array.subarray(slot * size, (slot + 1) * size) ?? [])];
  });
const slotsOf = (mesh: InstancedMesh) =>
  Array.from({ length: mesh.count }, (_, slot) => slotOf(mesh, slot));
/** The drawn slots of everything but the cars. */
const drawn = (life: ReturnType<typeof street>) => meshesOf(life).slice(0, 4).map(slotsOf);
/**
 * Every parked car once, with its place, type, paint, plate, pose and lamps; its level depends a
 * little on the way (REQ-077).
 */
const carsOf = (life: ReturnType<typeof street>) =>
  meshesOf(life).slice(4).flatMap(slotsOf).map(String).sort();
function camera(x: number, angle: number) {
  const eye = new PerspectiveCamera(50, 1.6, 0.1, 1000);
  eye.position.set(x, 2, 0);
  eye.rotation.y = angle;
  return eye;
}

describe("the street in view (REQ-073)", () => {
  it("draws the same slots as a street that is packed anew for each view", () => {
    const life = street();
    let cars = 0;
    for (let step = 0; step < 60; step++) {
      const eye = camera(step * 9 - 300, step * 0.11);
      life.update(step / 4, step * 250);
      life.updateView(eye);
      uploaded(life);
      if (step === 20) life.setPostPose("lamp", 20, new Matrix4().makeTranslation(3, 0, -4), true);
      if (step === 25) life.showShoved([shovedCar()], 8);
      uploaded(life);
      if (step < 30) continue;
      const fresh = street();
      fresh.setPostPose("lamp", 20, new Matrix4().makeTranslation(3, 0, -4), true);
      fresh.showShoved([shovedCar()], 8);
      fresh.update(step / 4, step * 250);
      fresh.updateView(eye);
      uploaded(fresh);
      expect(drawn(life)).toEqual(drawn(fresh));
      expect(carsOf(life)).toEqual(carsOf(fresh));
      cars += carsOf(life).length;
    }
    expect(cars).toBeGreaterThan(50);
    // The matrix, and one buffer with the other 13 numbers of a car.
    const near = life.group.getObjectByName("Parked cars 0") as InstancedMesh;
    expect(buffersOf(near).map(sizeOf)).toEqual([16, 13]);
  });

  it("uploads nothing while the same things stay in view", () => {
    const life = street();
    life.updateView(camera(0, 0));
    expect(uploaded(life)).toBeGreaterThan(0);
    const versions = () =>
      meshesOf(life).map((mesh) => buffersOf(mesh).map(({ version }) => version));
    const before = versions();
    life.updateView(camera(0.01, 0.0001));
    expect(versions()).toEqual(before);
    expect(uploaded(life)).toBe(0);
  });

  it("uploads only the slots behind the first change", () => {
    const life = street();
    // Along +x: the far end of the street comes first in no list, so new things come last.
    life.updateView(camera(-40, -Math.PI / 2));
    uploaded(life);
    life.updateView(camera(-39, -Math.PI / 2 - 0.02));
    const all = meshesOf(life).reduce((sum, mesh) => sum + mesh.count * buffersOf(mesh).length, 0);
    expect(uploaded(life)).toBeLessThan(all / 4);
  });
});

describe("REQ-104 two views of one street", () => {
  it("shows each of them the same slots as a street of its own", () => {
    const [both, ...alone] = [street(), street(), street()];
    const eyes = [camera(0, 0), camera(0, 0)];
    for (let step = 0; step < 60; step++) {
      // They drive apart, look to other sides, and pass the line between near and far cars.
      eyes[0]?.position.setX(step * 9 - 300);
      eyes[1]?.position.setX(200 - step * 5);
      eyes.forEach((eye, i) => (eye.rotation.y = step * (i ? -0.07 : 0.11)));
      for (const life of [both, ...alone]) {
        life.update(step / 4, step * 250);
        if (step === 20)
          life.setPostPose("lamp", 20, new Matrix4().makeTranslation(3, 0, -4), true);
        // A post that comes from far away stands near both from then on.
        if (step === 30)
          life.setPostPose("lamp", 59, new Matrix4().makeTranslation(-560, 0, 0), false);
        if (step === 25) life.showShoved([shovedCar()], 8);
      }
      eyes.forEach((eye, i) => {
        const own = alone[i] as typeof both;
        both.updateView(eye, 0, eyes);
        own.updateView(eye);
        for (const life of [both, own]) uploaded(life);
        expect(meshesOf(both).map(slotsOf)).toEqual(meshesOf(own).map(slotsOf));
      });
    }
  });

  it("goes back to one view without a trace of the other", () => {
    const [life, fresh] = [street(), street()];
    const [first, second] = [camera(0, 0), camera(300, 2)];
    life.updateView(first, 0, [first, second]);
    life.updateView(second, 0, [first, second]);
    life.updateView(first, 0, [first]);
    fresh.updateView(first);
    for (const one of [life, fresh]) uploaded(one);
    expect(meshesOf(life).map(slotsOf)).toEqual(meshesOf(fresh).map(slotsOf));
  });
});

describe("REQ-104 what a view keeps", () => {
  const places = [0, 1, 2].map((x): Packed => ({ center: new Vector3(x, 0, 0), radius: 1 }));
  const sightOf = (...seen: readonly number[]) => ({
    reach: vi.fn<Sight["reach"]>(() => true),
    sees: ({ x }: Vector3) => seen.includes(x),
  });
  function packed() {
    const mesh = new InstancedMesh(undefined, undefined, 8);
    const write = vi.fn<(item: Packed, slot: number) => void>();
    return { mesh, write, packing: createPacking(mesh, places, [mesh.instanceMatrix], write) };
  }

  it("asks what is near once for each view, and again after a change", () => {
    const { packing } = packed();
    const [red, blue] = [sightOf(0), sightOf(1, 2)];
    const asked = () => [red, blue].map(({ reach }) => reach.mock.calls.length);
    const picture = () => {
      for (const sight of [red, blue]) packing.update(sight);
    };
    for (let i = 0; i < 3; i++) picture();
    expect(asked()).toEqual([3, 3]);
    expect(packing.slots).toEqual([places[1], places[2]]);
    // Something has moved: both look again, whoever was shown last.
    packing.refresh([places[1] as Packed]);
    expect(asked()).toEqual([3, 6]);
    for (let i = 0; i < 3; i++) picture();
    expect(asked()).toEqual([6, 6]);
    // The camera of red has come to another cell.
    const before = red.reach;
    red.reach = vi.fn(({ x }: Vector3) => x > 0);
    picture();
    packing.update(red);
    expect([before.mock.calls.length, ...asked()]).toEqual([6, 3, 6]);
    expect(packing.slots).toEqual([]);
  });

  it("does not pack for the view before when the moving cars take their slots", () => {
    const { mesh, packing, write } = packed();
    const [red, blue] = [sightOf(0), sightOf(1, 2)];
    packing.update(red);
    packing.update(blue);
    write.mockClear();
    packing.lead(3);
    packing.lead(3);
    expect(write).not.toHaveBeenCalled();
    // Only the moving cars, until the street comes.
    expect(mesh.count).toBe(3);
    packing.update(red);
    expect(write.mock.calls).toEqual([[places[0], 3]]);
    expect(mesh.count).toBe(4);
    // The same view goes on: only a new number of moving cars packs again.
    packing.follow();
    expect(write).toHaveBeenCalledOnce();
    packing.lead(1);
    packing.follow();
    expect(write.mock.lastCall).toEqual([places[0], 1]);
    expect(mesh.count).toBe(2);
  });

  it("goes with the view", async () => {
    setFlagsFromString("--expose-gc");
    const collect = runInNewContext("gc") as () => void;
    const life = street();
    const { packing } = packed();
    const first = camera(0, 0);
    const gone = (() => {
      const [second, sight] = [camera(90, 1), sightOf(0)];
      life.updateView(second, 0, [first, second]);
      packing.update(sight);
      return [new WeakRef<object>(second), new WeakRef<object>(sight)];
    })();
    life.updateView(first, 0, [first]);
    packing.update(sightOf(1));
    await new Promise((done) => setTimeout(done));
    collect();
    expect(gone.map((ref) => ref.deref())).toEqual([undefined, undefined]);
  });
});
