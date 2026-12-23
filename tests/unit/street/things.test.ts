// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: the furniture that breaks, named as the drawn instances.
import { InstancedMesh, Matrix4, Vector3 } from "three";
import { expect, it } from "vitest";
import { createStreetLife, parseStreetLife } from "../../../src/street";
import { collectThings } from "../../../src/street/things";
import { fakeCanvas } from "./fakeCanvas";

const street = parseStreetLife({
  benches: [[1, 2]],
  bins: [[3, 4]],
  bikeStands: [[5, 6, 0.5]],
  postBoxes: [[7, 8, 1]],
  busStops: [
    { x: 0, z: 0, heading: 0, shelter: false, bench: false, bin: false },
    { x: 20, z: 0, heading: Math.PI / 2, shelter: true, bench: true, bin: true },
  ],
  speedTraps: [{ x: 50, z: 0, heading: 0, limit: 50, reach: 5, camera: [50, 6] }],
});
const things = collectThings(street);
const MESHES = {
  bench: "Benches",
  bin: "Bins",
  bikeStand: "Bicycle stands",
  postBox: "Post boxes",
  stopShelter: "Bus stop shelter",
  stopBench: "Bus stop bench",
  stopBin: "Bus stop bin",
  camera: "Speed cameras",
} as const;

it("lists each piece once, with its kind and place", () => {
  expect(things.map(({ name, kind }) => [name, kind])).toEqual([
    ["bench:0", "bench"],
    ["bin:0", "bin"],
    ["bikeStand:0", "bikeStand"],
    ["postBox:0", "postBox"],
    ["stopShelter:1", "busShelter"],
    ["stopBench:1", "bench"],
    ["stopBin:1", "bin"],
    ["camera:0", "camera"],
  ]);
});

it("stands where its drawn shape stands, and moves that instance by its name", () => {
  const life = createStreetLife(street, { terrain: () => 0 }, fakeCanvas());
  const shift = new Matrix4().makeTranslation(0, 0, 100);
  for (const { name, x, z, height, footprint } of things) {
    const mesh = life.group.getObjectByName(
      MESHES[name.split(":")[0] as keyof typeof MESHES],
    ) as InstancedMesh;
    const matrix = new Matrix4();
    const drawn = () => {
      mesh.getMatrixAt(0, matrix);
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox?.clone();
      if (!box) throw new Error("No shape");
      const middle = box.getCenter(new Vector3()).setY(0).applyMatrix4(matrix);
      return { middle, top: box.max.y };
    };
    const { middle, top } = drawn();
    // The roof of the shelter reaches farther than its walls, the camera box is thicker than its pole.
    expect(Math.hypot(middle.x - x, middle.z - z)).toBeLessThan(0.1);
    expect(Math.abs(top - height)).toBeLessThan(0.05);
    if (typeof footprint !== "number") expect(footprint).toHaveLength(4);
    life.setThingPose(name, shift);
    expect(drawn().middle.z).toBeCloseTo(middle.z + 100, 5);
  }
});

it("a camera that was knocked over takes no pictures", () => {
  const drive = (life: ReturnType<typeof createStreetLife>, now: number) =>
    life.observeCar({ x: 49.5, z: 0 }, { x: 50.5, z: 0 }, 30, now);
  const life = createStreetLife(street, { terrain: () => 0 }, fakeCanvas());
  expect(drive(life, 10_000)).toMatchObject({ index: 0, kmh: 108 });
  expect(life.flashOpacity(10_000)).toBeGreaterThan(0);
  const broken = createStreetLife(street, { terrain: () => 0 }, fakeCanvas());
  broken.setThingPose("camera:0", new Matrix4());
  expect(drive(broken, 10_000)).toBeNull();
  expect(broken.flashOpacity(10_000)).toBe(0);
});
