// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: a frame of the street costs what comes into view, not what stands in the district.
import { InstancedBufferAttribute, InstancedMesh, Matrix4, PerspectiveCamera } from "three";
import { describe, expect, it } from "vitest";
import { createStreetLife, parseStreetLife } from "../../../src/street";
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
const NAMES = [
  ...["Street lamps", "Lights", "Bins", "Signals (car)"],
  ...["Parked cars 0", "Parked cars 1"],
];
const meshesOf = (life: ReturnType<typeof street>) =>
  NAMES.map((name) => life.group.getObjectByName(name) as InstancedMesh);

/** Every per-instance attribute of a mesh. */
const attributesOf = (mesh: InstancedMesh) =>
  [mesh.instanceMatrix, mesh.instanceColor, ...Object.values(mesh.geometry.attributes)].filter(
    (attribute) => attribute instanceof InstancedBufferAttribute,
  );
/** The numbers in the drawn slots of every attribute. */
const drawn = (life: ReturnType<typeof street>) =>
  meshesOf(life)
    .slice(0, 4)
    .map((mesh) =>
      attributesOf(mesh).map(({ array, itemSize }) => [...array.slice(0, mesh.count * itemSize)]),
    );
/** Every parked car once, with its place and look; its level depends a little on the way (REQ-077). */
const carsOf = (life: ReturnType<typeof street>) =>
  meshesOf(life)
    .slice(4)
    .flatMap((mesh) =>
      Array.from({ length: mesh.count }, (_, slot) =>
        attributesOf(mesh).map(({ array, itemSize }) =>
          [...array.slice(slot * itemSize, (slot + 1) * itemSize)].join(),
        ),
      ),
    )
    .map(String)
    .sort();
const seen = new WeakMap<InstancedBufferAttribute, number>();
/** Slots that three.js would upload since the last call: the marked ones, or all without marks. */
function uploaded(life: ReturnType<typeof street>) {
  let slots = 0;
  for (const attribute of meshesOf(life).flatMap(attributesOf)) {
    const changed = seen.get(attribute) !== attribute.version;
    seen.set(attribute, attribute.version);
    if (changed && attribute.updateRanges.length === 0) slots += attribute.count;
    for (const { count } of attribute.updateRanges) slots += count / attribute.itemSize;
    attribute.clearUpdateRanges();
  }
  return slots;
}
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
      if (step === 20) life.setPostPose("lamp", 20, new Matrix4().makeTranslation(3, 0, -4), true);
      if (step === 25) life.crushParkedCar(24);
      if (step < 30) continue;
      const fresh = street();
      fresh.setPostPose("lamp", 20, new Matrix4().makeTranslation(3, 0, -4), true);
      fresh.crushParkedCar(24);
      fresh.update(step / 4, step * 250);
      fresh.updateView(eye);
      expect(drawn(life)).toEqual(drawn(fresh));
      expect(carsOf(life)).toEqual(carsOf(fresh));
      cars += carsOf(life).length;
    }
    expect(cars).toBeGreaterThan(50);
  });

  it("uploads nothing while the same things stay in view", () => {
    const life = street();
    life.updateView(camera(0, 0));
    expect(uploaded(life)).toBeGreaterThan(0);
    const versions = () => meshesOf(life).map((mesh) => attributesOf(mesh).map((a) => a.version));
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
    const all = meshesOf(life).reduce(
      (sum, mesh) => sum + mesh.count * attributesOf(mesh).length,
      0,
    );
    expect(uploaded(life)).toBeLessThan(all / 4);
  });
});
