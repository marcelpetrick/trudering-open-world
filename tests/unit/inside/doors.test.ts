// SPDX-License-Identifier: GPL-3.0-or-later
import { BufferGeometry, Float32BufferAttribute, Mesh } from "three";
import { describe, expect, it } from "vitest";
import {
  DOOR_ANGLE,
  DOOR_NEAR,
  DOOR_REACH,
  createDoorIndex,
  headingGap,
  readDoors,
  type HouseDoor,
} from "../../../src/inside/doors";
import { prepareFacadeGeometry } from "../../../src/look/facadeGeometry";
import type { HouseStyles } from "../../../src/look/houseStyle";
import { houseMesh } from "./fixtures";

const door = (over: Partial<HouseDoor> = {}): HouseDoor => ({
  ...{ building: 1, x: 0, y: 0, z: 0, heading: 0, width: 1, height: 2.1, garage: false },
  ...over,
});

describe("the doors in the wall mesh (REQ-065)", () => {
  it("finds the threshold, the size and the direction into the house", () => {
    // The front wall runs along z = 0 from x = 10 to x = 0; the house lies behind it (z < 0).
    const [found, ...rest] = readDoors(houseMesh({ door: [0, 4, 1, 2.1] }));
    expect(rest).toEqual([]);
    expect(found?.building).toBe(7);
    expect(found?.x).toBeCloseTo(4, 5);
    expect(found?.z).toBeCloseTo(0, 5);
    expect(found?.y).toBeCloseTo(100.4, 5);
    expect(headingGap(found?.heading ?? 0, Math.PI)).toBeCloseTo(0, 5);
    expect(found).toMatchObject({ width: 1, garage: false });
    expect(found?.height).toBeCloseTo(2.1, 5);
  });

  it("knows a garage door by its low sill", () => {
    const [found] = readDoors(houseMesh({ door: [0, 4, 2.4, 2], garage: true }));
    expect(found?.garage).toBe(true);
    expect(found?.y).toBeCloseTo(100.04, 5);
    expect(found?.height).toBeCloseTo(2, 5);
  });

  it("finds none in a house without a door, and none in a mesh without the look", () => {
    expect(readDoors(houseMesh({ door: null }))).toEqual([]);
    const plain = new BufferGeometry();
    plain.setAttribute("position", new Float32BufferAttribute(new Float32Array(9), 3));
    expect(readDoors(new Mesh(plain))).toEqual([]);
  });

  it("reads what the look really writes", () => {
    const styles: HouseStyles = { 7: ["plaster", "#ffffff", "slate", 2, 0, false, [0, 4, 1, 2.1]] };
    const mesh = houseMesh({ door: [0, 4, 1, 2.1] });
    expect(mesh.geometry.getAttribute("lookDoor").count).toBeGreaterThan(0);
    expect(() => prepareFacadeGeometry(mesh, styles)).toThrow("wall indices");
  });
});

describe("the door the player can open", () => {
  const index = createDoorIndex([
    door(),
    door({ building: 2, x: 0.9 }),
    door({ building: 3, x: 40 }),
  ]);

  it("is the nearest one within reach, in front of the player", () => {
    expect(index.count).toBe(3);
    expect(index.at(0, -1, 0)?.building).toBe(1);
    expect(index.at(0.8, -1, 0)?.building).toBe(2);
    expect(index.at(0, -DOOR_REACH, 0)?.building).toBe(1);
    expect(index.at(0, -DOOR_REACH - 0.01, 0)).toBeUndefined();
  });

  it("is none when the player looks away or stands behind the wall", () => {
    expect(index.at(0, -1, DOOR_ANGLE - 0.01)?.building).toBe(1);
    expect(index.at(0, -1, -DOOR_ANGLE - 0.01)).toBeUndefined();
    expect(index.at(0, 1, 0)).toBeUndefined();
  });

  it("is near before it is in reach", () => {
    expect(index.near(40, -DOOR_NEAR)).toBe(true);
    expect(index.near(40, -DOOR_NEAR - 0.1)).toBe(false);
  });
});
