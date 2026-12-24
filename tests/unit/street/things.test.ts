// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: the furniture that breaks, named as the drawn instances.
import { InstancedMesh, Matrix4, Vector3, type Box3 } from "three";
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
  goals: [
    [30, 40, 0.3, 7.32],
    [60, 40, 2, 3],
  ],
  floodlights: [[70, 0, 1]],
  hoops: [[80, 0, 0]],
  tables: [[90, 0, 0.7]],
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
  goal: "Goals (7.32 m)",
  floodlight: "Floodlights",
  table: "Table tennis tables",
} as const;
/** The drawn shape of the hoop reaches over the court; only its post stands in the way. */
const standing = things.filter(({ name }) => !name.startsWith("hoop") && name !== "goal:1");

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
    ["goal:0", "goal"],
    ["goal:1", "goal"],
    ["floodlight:0", "floodlight"],
    ["hoop:0", "hoop"],
    ["table:0", "table"],
  ]);
});

it("stands where its drawn shape stands, and moves that instance by its name", () => {
  const life = createStreetLife(street, { terrain: () => 0 }, fakeCanvas());
  const shift = new Matrix4().makeTranslation(0, 0, 100);
  for (const { name, x, z, height, footprint } of standing) {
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

// REQ-069: the sports ground.
function drawnBox(name: string) {
  const life = createStreetLife(street, { terrain: () => 0 }, fakeCanvas());
  const mesh = life.group.getObjectByName(name) as InstancedMesh;
  mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox as Box3;
  return { min, max };
}

it("draws goals of the real size with their net behind the goal line", () => {
  const big = drawnBox("Goals (7.32 m)");
  // 7.32 m between the posts and 2.44 m under the bar; posts and bar are 0.12 m thick.
  expect(big.max.z - big.min.z).toBeCloseTo(7.32 + 0.24, 2);
  expect(big.max.y).toBeCloseTo(2.44 + 0.12, 2);
  expect(big.max.x).toBeCloseTo(0.06, 2);
  expect(big.min.x).toBeLessThan(-1.5);
  const small = drawnBox("Goals (3 m)");
  expect(small.max.y).toBeCloseTo(2 + 0.12, 2);
});

it("hangs the hoop 3.05 m high in front of its post", () => {
  const [hoop] = things.filter(({ kind }) => kind === "hoop");
  expect(hoop).toMatchObject({ x: 80, z: 0, footprint: 0.08 });
  const { min, max } = drawnBox("Basketball hoops");
  expect(min.x).toBeCloseTo(-0.08, 2);
  expect(max.x).toBeGreaterThan(1.4);
  expect(max.y).toBeCloseTo(3.95, 2);
});

it("turns a team bench toward its pitch and leaves the others as they are", () => {
  const seats = parseStreetLife({
    benches: [
      [1, 2],
      [5, 6, Math.PI / 2],
    ],
  });
  const [plain, turned] = collectThings(seats);
  expect(plain?.face).toBeCloseTo(Math.PI / 2, 9);
  expect(turned?.face).toBeCloseTo((3 * Math.PI) / 2, 9);
  const life = createStreetLife(seats, { terrain: () => 0 }, fakeCanvas());
  const mesh = life.group.getObjectByName("Benches") as InstancedMesh;
  const matrix = new Matrix4();
  const back = (i: number) => {
    mesh.getMatrixAt(i, matrix);
    return new Vector3(0, 0, 1).transformDirection(matrix);
  };
  // The back rest lies on the local +z side, so it points away from what the bench faces.
  expect(back(0).z).toBeCloseTo(1, 6);
  expect(back(1).z).toBeCloseTo(-1, 6);
});
