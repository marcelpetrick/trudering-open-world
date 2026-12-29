// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-105: the picture of the garage: a house and its door in two draw calls, on the ground.
import { Mesh, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { createGarageModel } from "../../../../src/city/garage/model";
import { DOOR, GARAGE, HOUSE, onGarageGround, placeAt } from "../../../../src/city/garage/site";
import { MOVER_LAYER } from "../../../../src/shadows";
import { LENS_HEIGHT } from "../../../../src/street/furniture";

/** The ground falls by 1 cm for each metre to the east. */
const slope = (x: number) => 527 - 0.01 * x;

function build(groundAt: (x: number, z: number) => number = slope) {
  const model = createGarageModel(groundAt);
  model.group.updateMatrixWorld(true);
  const [house, door] = model.group.children.map((one) => {
    if (!(one instanceof Mesh)) throw new Error("no mesh");
    return one as Mesh;
  }) as [Mesh, Mesh];
  return { model, house, door };
}
/** The drawn corners in the world. */
function corners(mesh: Mesh): Vector3[] {
  mesh.updateWorldMatrix(true, false);
  const geometry = mesh.geometry;
  const { start, count } = geometry.drawRange;
  const position = geometry.getAttribute("position");
  const end = Math.min(position.count, start + count);
  return Array.from({ length: end - start }, (_, index) =>
    new Vector3().fromBufferAttribute(position, start + index).applyMatrix4(mesh.matrixWorld),
  );
}
const heights = (mesh: Mesh) => corners(mesh).map(({ y }) => y);

describe("REQ-105 the picture of the garage", () => {
  it("is two meshes with one material, which both take and throw shadows", () => {
    const { model, house, door } = build();
    expect(model.group.children).toHaveLength(2);
    expect(house.material).toBe(door.material);
    expect([house, door].every((mesh) => mesh.castShadow && mesh.receiveShadow)).toBe(true);
    // The door moves, so it is drawn into the shadows of what moves.
    expect([house.layers.mask, door.layers.mask]).toEqual([1, 1 << MOVER_LAYER]);
    expect([model.group.position.x, model.group.position.z]).toEqual([GARAGE.x, GARAGE.z]);
    expect(model.group.rotation.y).toBe(GARAGE.heading);
  });

  it("stands on sloping ground: no wall ends in the air, and the pavement lies on it", () => {
    const { house } = build();
    const all = corners(house);
    const lowest = Math.min(...all.map(({ y }) => y));
    const under = [-1, 1].flatMap((x) =>
      [-1, 1].map((z) => placeAt((z * HOUSE.length) / 2, (x * HOUSE.width) / 2)),
    );
    for (const { x } of under) expect(lowest).toBeLessThan(slope(x));
    // Between the house and the end of the forecourt nothing but the pavement is near the ground.
    const { x, z } = placeAt(11, 0);
    const paving = all.filter((at) => Math.hypot(at.x - x, at.z - z) < 4 && at.y < 530);
    expect(paving.length).toBeGreaterThan(20);
    for (const at of paving) {
      expect(at.y - slope(at.x)).toBeGreaterThan(0.01);
      expect(at.y - slope(at.x)).toBeLessThan(0.08);
      expect(onGarageGround(at.x, at.z)).toBe(true);
    }
  });

  it("closes the opening down to the ground, and rolls the door up out of the way", () => {
    const { model, door } = build();
    const ground = [-1, 1].map((side) =>
      slope(placeAt(HOUSE.length / 2, (side * DOOR.width) / 2).x),
    );
    const top = () => Math.max(...heights(door));
    const low = () => Math.min(...heights(door));
    const closed = top();
    expect(low()).toBeLessThanOrEqual(Math.min(...ground));
    expect(closed - low()).toBeGreaterThanOrEqual(DOOR.height);
    model.lift(0.5);
    const half = low();
    expect(half - Math.min(...ground)).toBeGreaterThan(2);
    // What has gone up is in the box above the door, never above the roof.
    expect(top()).toBeLessThan(closed + 0.35);
    model.lift(1);
    expect(low()).toBeGreaterThan(closed - 0.15);
    expect(top()).toBeLessThan(closed + 0.35);
    model.lift(0);
    expect([top(), Math.min(...heights(door))]).toEqual([closed, expect.closeTo(low(), 9)]);
  });

  it("has a lamp before the door, as high above the ground as those of the streets", () => {
    const { model, house } = build();
    const { x, y, z } = model.lamp;
    expect(y - slope(x)).toBeCloseTo(LENS_HEIGHT, 9);
    const door = placeAt(HOUSE.length / 2, 0);
    expect(Math.hypot(x - door.x, z - door.z)).toBeLessThan(2);
    // Its glass is drawn there.
    const near = corners(house).filter((at) => at.distanceTo(new Vector3(x, y, z)) < 0.35);
    expect(near.length).toBeGreaterThan(10);
  });

  it("frees all that it made", () => {
    const { model, house, door } = build(() => 0);
    const gone = vi.fn();
    house.geometry.addEventListener("dispose", gone);
    door.geometry.addEventListener("dispose", gone);
    model.free();
    expect(gone).toHaveBeenCalledTimes(2);
  });
});
