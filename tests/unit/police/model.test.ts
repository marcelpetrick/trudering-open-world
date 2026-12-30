// SPDX-License-Identifier: GPL-3.0-or-later
import { Box3, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { UNSEEN } from "../../../src/cars/carFleet";
import { POLICE_VARIANT } from "../../../src/cars/carShapes";
import { HALF_LENGTH, HALF_WIDTH, HEIGHT } from "../../../src/police/drive";
import { createPoliceModel, FLASH_SECONDS, POLICE_SHAPE } from "../../../src/police/model";
import { instanceValues } from "../npc/fixtures";

const NEAR = { x: 10, y: 7, z: -15 };
const FAR = { x: 10, y: 7, z: 80 };
const ON = () => true;
const OFF = () => false;

function parts() {
  const model = createPoliceModel();
  const meshes = model.group.children.filter((part) => part instanceof InstancedMesh);
  const [near, far, ...lamps] = meshes as [InstancedMesh, InstancedMesh, ...InstancedMesh[]];
  return { model, meshes, near, far, lamps };
}
const pose = { x: 10, y: 5, z: -20, heading: Math.PI / 2, speed: 0 };
const glow = (lamp: InstancedMesh | undefined) =>
  (lamp?.material as MeshStandardMaterial).emissiveIntensity;
const triangles = ({ geometry }: InstancedMesh) => (geometry.index?.count ?? NaN) / 3;

describe("the police car model (REQ-051)", () => {
  it("costs at most 4 draw calls, and no shadow pass", () => {
    const { model, meshes, near, far, lamps } = parts();
    expect(meshes).toHaveLength(4);
    expect(meshes.filter(({ castShadow }) => castShadow)).toEqual([]);
    // All four near, and all four far away: one of the two bodies has nothing to draw.
    const four = [0, 5, 10, 15].map((x) => ({ ...pose, x }));
    model.update(four, [NEAR], ON, 0);
    expect([near.visible, far.visible, near.count]).toEqual([true, false, 4]);
    model.update(four, [FAR], ON, 0);
    expect([near.visible, far.visible, far.count]).toEqual([false, true, 4]);
    expect([near, far, ...lamps].map(triangles)).toEqual([7530, 1442, 12, 12]);
  });

  it("is hidden until it is placed, and again after the chase", () => {
    const { model, near, lamps } = parts();
    expect(model.group.visible).toBe(false);
    model.update([undefined, pose], [NEAR], ON, 0);
    expect(model.group.visible).toBe(true);
    const placed = new Matrix4();
    for (const mesh of [near, ...lamps]) {
      expect([mesh.count, mesh.frustumCulled]).toEqual([1, false]);
      mesh.getMatrixAt(0, placed);
      const nose = new Vector3(0, 0, 1).applyMatrix4(placed);
      expect(nose.toArray()).toEqual([11, 5, expect.closeTo(-20, 5)]);
    }
    model.update([], [NEAR], ON, 0);
    expect(model.group.visible).toBe(false);
  });

  it("draws both levels of detail and the lights unseen while the game loads (REQ-073)", () => {
    const { model, meshes, near, far } = parts();
    const undo = model.rehearse();
    expect(model.group.visible).toBe(true);
    // Both levels show one car, and each light is on both. The dented car is drawn too.
    expect(model.group.children).toHaveLength(5);
    expect(meshes.map(({ visible, count }) => [visible, count])).toEqual([
      ...[1, 1, 2, 2].map((count) => [true, count]),
    ]);
    for (const mesh of [near, far]) expect(mesh.instanceMatrix.array[13]).toBe(UNSEEN);
    undo();
    expect([model.group.visible, near.count, far.count]).toEqual([false, 0, 0]);
  });

  it("keeps the cars of a running chase and their dents when it rehearses again (REQ-080)", () => {
    const { model } = parts();
    model.update([pose], [NEAR], ON, 0);
    model.dent(0, { x: 10.1, y: 5.55, z: -20.88, dent: [0, 0, 1], speed: 10 });
    model.rehearse()();
    expect([model.group.visible, model.ownShapes]).toEqual([true, 1]);
    model.update([pose], [NEAR], ON, 0.1);
    expect(model.ownShapes).toBe(1);
  });

  it("draws ten cars with the calls of one, and no eleventh (REQ-061)", () => {
    const { model, near, far, lamps } = parts();
    const others = [20, 30, 40].map((x) => ({ ...pose, x, z: -15 }));
    model.update([pose, undefined, ...others.slice(1)], [{ ...NEAR, x: 25 }], ON, 0);
    const placed = new Matrix4();
    for (const mesh of [near, ...lamps]) {
      expect(mesh.count).toBe(3);
      mesh.getMatrixAt(2, placed);
      expect(new Vector3().setFromMatrixPosition(placed).x).toBe(40);
    }
    const eleven = Array.from({ length: 11 }, (_, i) => ({ ...pose, x: 5 + i, z: -15 }));
    model.update(eleven, [NEAR], ON, 0);
    expect([near, far, ...lamps].map(({ visible, count }) => visible && count)).toEqual([
      ...[10, false, 10, 10],
    ]);
    // Bodies near and far, and two lights: ten cars add no mesh. All are silver police cars.
    expect(model.group.children).toHaveLength(4);
    const cars = Array.from({ length: 10 }, (_, slot) => slot);
    const paints = cars.map((slot) => instanceValues(near, "instancePaint", slot));
    expect(new Set(paints.map(String)).size).toBe(1);
    expect(cars.flatMap((slot) => instanceValues(near, "instanceVariant", slot))).toEqual(
      cars.map(() => POLICE_VARIANT),
    );
  });

  it("a hit car has dents of its own and drives on with them; the others stay instances (REQ-082)", () => {
    const { model, near, lamps } = parts();
    const other = { ...pose, x: 20 };
    const own = () =>
      model.group.children.filter((part) => part instanceof Mesh && part.name === "NPC wreck");
    model.update([pose, other], [NEAR], ON, 0);
    expect([near.count, own().length, model.ownShapes]).toEqual([2, 0, 0]);
    // The red car runs into its left front door at 60 km/h; the car faces +x.
    const hit = { x: 10.1, y: 5.55, z: -20.88, dent: [0, 0, 1], speed: 60 / 3.6 } as const;
    const loose = model.dent(0, hit);
    expect(loose?.parts.map(({ kind }) => kind)).toEqual(["cap", "door"]);
    expect(loose?.paint).toBe(0xb9bdc1);
    model.update([{ ...pose, x: 12 }, other], [NEAR], ON, 0.1);
    expect([near.count, model.ownShapes]).toEqual([1, 1]);
    const [mesh] = own();
    expect(mesh?.position.toArray()).toEqual([12, 5, -20]);
    // Its driver sits in it, its lights are on the roof, its hazard lights are off.
    expect(instanceValues(mesh as InstancedMesh, "instanceLamps")).toEqual([0, 0, 0, 1]);
    expect(lamps.map(({ count }) => count)).toEqual([2, 2]);
    // The wheels turn on.
    const turn = () => instanceValues(mesh as InstancedMesh, "instancePose")[0];
    const before = turn();
    model.update([{ ...pose, x: 13, speed: 10 }, other], [NEAR], ON, 0.2);
    expect(turn()).not.toBe(before);
    // It has gone: the next car in its place is whole.
    model.update([undefined, other], [NEAR], ON, 0.3);
    expect([own().length, model.ownShapes]).toEqual([0, 0]);
    model.update([pose, other], [NEAR], ON, 0.4);
    expect(near.count).toBe(2);
    expect(model.dent(3, hit)).toBeUndefined();
  });

  it("frees the dented cars when the police part stops, and starts whole again (REQ-080, REQ-082)", () => {
    const { model, near } = parts();
    model.update([pose], [NEAR], ON, 0);
    model.dent(0, { x: 10.1, y: 5.55, z: -20.88, dent: [0, 0, 1], speed: 10 });
    const own = () =>
      model.group.children.filter(
        (part): part is Mesh => part instanceof Mesh && part.name === "NPC wreck",
      );
    const freed = vi.fn();
    for (const { geometry } of own()) geometry.addEventListener("dispose", freed);
    model.clear();
    expect(freed).toHaveBeenCalledTimes(1);
    expect([own().length, model.ownShapes, model.group.visible]).toEqual([0, 0, false]);
    model.update([pose], [NEAR], ON, 1);
    expect([near.count, model.group.visible]).toEqual([1, true]);
  });

  it("at most two police cars have a shape of their own (REQ-082)", () => {
    const { model, near } = parts();
    const three = [4, 10, 16].map((x) => ({ ...pose, x }));
    model.update(three, [NEAR], ON, 0);
    const hit = (car: number) =>
      model.dent(car, { x: 6 * car + 6, y: 5.55, z: -20, dent: [-1, 0, 0], speed: 10 });
    expect([hit(0), hit(1), hit(2)].map(Boolean)).toEqual([true, true, false]);
    expect(hit(1)).toBeDefined();
    model.update(three, [NEAR], ON, 0.1);
    expect([near.count, model.ownShapes]).toEqual([1, 2]);
  });

  it("is a short saloon in silver with a driver, its lights on the roof (REQ-077)", () => {
    const { model, near, lamps } = parts();
    model.update([pose], [NEAR], ON, 0);
    expect(instanceValues(near, "instanceVariant")).toEqual([POLICE_VARIANT]);
    expect(POLICE_SHAPE).toMatchObject({ name: "police car", paint: 0xb9bdc1 });
    expect(instanceValues(near, "instanceLamps")).toEqual([0, 0, 0, 1]);
    // It fits into the box of its collisions.
    expect(POLICE_SHAPE.length / 2).toBeLessThanOrEqual(HALF_LENGTH);
    expect(POLICE_SHAPE.width / 2).toBeLessThanOrEqual(HALF_WIDTH);
    expect(POLICE_SHAPE.height).toBe(HEIGHT);
    const bar = new Box3();
    for (const { geometry } of lamps) {
      geometry.computeBoundingBox();
      bar.union(geometry.boundingBox as Box3);
    }
    expect(bar.min.y).toBeCloseTo(HEIGHT - 0.03, 6);
    expect(bar.max.y).toBeCloseTo(HEIGHT + 0.1, 6);
    expect([bar.min.x, bar.max.x]).toEqual([expect.closeTo(-0.4, 6), expect.closeTo(0.4, 6)]);
  });

  it("a dead car stands without a light, the others keep theirs (REQ-061)", () => {
    const { model, near, lamps } = parts();
    const other = { ...pose, x: 20 };
    model.update([{ ...pose, dead: true }, other], [NEAR], ON, 0);
    expect([near.count, ...lamps.map(({ count }) => count)]).toEqual([2, 1, 1]);
    const placed = new Matrix4();
    lamps[0]?.getMatrixAt(0, placed);
    expect(new Vector3().setFromMatrixPosition(placed).x).toBe(20);
    model.update([{ ...pose, dead: true }], [NEAR], ON, 0);
    expect([model.group.visible, near.count, lamps[0]?.count]).toEqual([true, 1, 0]);
  });

  it("rolls its wheels by the way that it drives, also backwards (REQ-077)", () => {
    const { model, near } = parts();
    const turnAt = (x: number) => {
      model.update([{ ...pose, x }], [{ ...NEAR, x }], ON, 0);
      return instanceValues(near, "instancePose")[0] ?? NaN;
    };
    const start = turnAt(10);
    // Its nose points towards +x, and the wheel has a radius of 0.325 m.
    expect(turnAt(10.2) - start).toBeCloseTo(0.2 / 0.325, 5);
    expect(turnAt(10.1) - start).toBeCloseTo(0.1 / 0.325, 5);
  });

  it("REQ-104 the cars of a chase that is over are dark beside those that flash", () => {
    const { model, lamps } = parts();
    const [left, right] = lamps as [InstancedMesh, InstancedMesh];
    const other = { ...pose, x: 30, heading: 0.7 };
    const middles = (lamp: InstancedMesh) =>
      Array.from({ length: lamp.count }, (_, i) => {
        const placed = new Matrix4();
        lamp.getMatrixAt(i, placed);
        lamp.geometry.computeBoundingBox();
        const { x, y, z } = (lamp.geometry.boundingBox as Box3)
          .getCenter(new Vector3())
          .applyMatrix4(placed);
        return [x, y, z].map((value) => Math.round(value * 1e4) / 1e4);
      });
    // Where the halves of both bars are while nobody flashes.
    model.update([pose, other], [NEAR], OFF, 0);
    const [[one, two], [oneToo, twoToo]] = [middles(left), middles(right)] as [
      [number[], number[]],
      [number[], number[]],
    ];
    const first = (index: number) => index === 0;
    model.update([pose, other], [NEAR], first, 0);
    expect([glow(left) > 1, glow(right)]).toEqual([true, 0]);
    // Both halves of the dark bar come from the light that is off.
    expect(middles(left)).toEqual([one]);
    expect(middles(right)).toEqual([oneToo, twoToo, two]);
    model.update([pose, other], [NEAR], first, FLASH_SECONDS);
    expect([glow(left), glow(right) > 1]).toEqual([0, true]);
    expect(middles(right)).toEqual([oneToo]);
    expect(middles(left)).toEqual([one, two, twoToo]);
  });

  it("REQ-104 is as fine as the nearest of two cameras needs it", () => {
    const { model, near, far } = parts();
    model.update([pose], [FAR, NEAR], ON, 0);
    expect([near.count, far.visible]).toEqual([1, false]);
    model.update([pose], [FAR, FAR], ON, 0);
    expect([near.visible, far.count]).toEqual([false, 1]);
  });

  it("flashes its two blue lights in turn during a chase only", () => {
    const { model, lamps } = parts();
    const [left, right] = lamps;
    model.update([pose], [NEAR], ON, 0);
    expect([glow(left) > 1, glow(right)]).toEqual([true, 0]);
    model.update([pose], [NEAR], ON, FLASH_SECONDS);
    expect([glow(left), glow(right) > 1]).toEqual([0, true]);
    model.update([pose], [NEAR], ON, 2 * FLASH_SECONDS);
    expect(glow(left)).toBeGreaterThan(1);
    model.update([pose], [NEAR], OFF, 0);
    expect([glow(left), glow(right)]).toEqual([0, 0]);
    // At most three flashes a second, so that they are safe to look at.
    expect(1 / FLASH_SECONDS).toBeLessThanOrEqual(3);
    for (const lamp of lamps) {
      const { r, g, b } = (lamp.material as MeshStandardMaterial).emissive;
      expect(b).toBeGreaterThan(4 * Math.max(r, g));
    }
  });
});
