// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { InstancedMesh, Matrix4, Mesh, Vector3, type BufferAttribute } from "three";
import { createStreetLife, parseStreetLife } from "../../../src/street";
import { fakeCanvas } from "./fakeCanvas";

const data = parseStreetLife({
  signalApproaches: [[12, 0, 0]],
  signals: [
    { x: 0, z: 5, heading: 0, kind: "car", group: 0 },
    { x: 9, z: 5, heading: 0, kind: "ped", group: 0 },
    { x: 20, z: 5, heading: 0, kind: "car", group: 0 },
  ],
  lamps: [[2, 5, 0]],
  signs: [
    [4, 5, 0, "205"],
    [6, 5, 0, "205"],
  ],
  bollards: [[8, 5]],
});
const flat = { terrain: () => 0 };
const shift = new Matrix4().makeTranslation(0, 0, 1);

function setup() {
  const life = createStreetLife(data, flat, fakeCanvas());
  life.updateView({ x: 0, z: 0 });
  const part = (name: string) => life.group.getObjectByName(name) as InstancedMesh;
  const placed = (name: string, index: number) => {
    const matrix = new Matrix4();
    part(name).getMatrixAt(index, matrix);
    return new Vector3().setFromMatrixPosition(matrix).toArray();
  };
  const colour = (index: number) => {
    const colors = part("Lights").instanceColor as BufferAttribute;
    return [colors.getX(index), colors.getY(index), colors.getZ(index)];
  };
  return { life, part, placed, colour };
}

describe("REQ-041 knocked posts in the street life", () => {
  it("moves the instance of that lamp, signal or bollard and its lenses, nothing else", () => {
    const { life, placed } = setup();
    // Lenses: the lamp head, three per car signal, two for the ped signal.
    expect(placed("Lights", 0)[2]).toBeCloseTo(5, 6);
    life.setPostPose("lamp", 0, shift, false);
    expect(placed("Street lamps", 0)).toEqual([2, 0, 6]);
    expect(placed("Lights", 0)[2]).toBeCloseTo(6, 6);
    life.setPostPose("signal", 2, shift, false);
    expect(placed("Signals (car)", 0)).toEqual([0, 0, 5]);
    expect(placed("Signals (car)", 1)).toEqual([20, 0, 6]);
    expect([4, 5, 6].map((lens) => placed("Lights", lens)[0])).toEqual(
      [20.305, 20.305, 20.305].map(Math.fround),
    );
    expect(placed("Lights", 1)[2]).toBeCloseTo(5, 6);
    life.setPostPose("signal", 1, shift, false);
    expect(placed("Signals (ped)", 0)).toEqual([9, 0, 6]);
    life.setPostPose("bollard", 0, shift, false);
    expect(placed("Bollards", 0)).toEqual([8, 0, 6]);
    // The pose replaces the last one, and a post that is not there changes nothing.
    life.setPostPose("lamp", 0, new Matrix4(), false);
    life.setPostPose("lamp", 7, shift, true);
    expect(placed("Street lamps", 0)).toEqual([2, 0, 5]);
  });

  it("draws a post moved before the first camera update", () => {
    const life = createStreetLife(data, flat, fakeCanvas());
    life.setPostPose("bollard", 0, shift, false);
    const bollards = life.group.getObjectByName("Bollards") as InstancedMesh;
    const matrix = new Matrix4();
    bollards.getMatrixAt(0, matrix);
    expect(bollards.count).toBe(1);
    expect(new Vector3().setFromMatrixPosition(matrix).toArray()).toEqual([8, 0, 6]);
  });

  it("keeps the poses when the camera enters another cell", () => {
    const { life, placed } = setup();
    life.setPostPose("bollard", 0, shift, false);
    life.updateView({ x: 600, z: 0 });
    life.updateView({ x: 0, z: 0 });
    expect(placed("Bollards", 0)).toEqual([8, 0, 6]);
  });

  it("turns off the lenses of a dark signal or lamp in every light state", () => {
    const { life, colour } = setup();
    life.update(0, 0);
    // At 0 s group 0 shows green: red and amber dim, green lit.
    expect(colour(3)).toEqual([0.1, 1, 0.45].map(Math.fround));
    life.setPostPose("signal", 0, new Matrix4(), true);
    expect([1, 2, 3].map(colour)).toEqual(
      [
        [0.15, 0.015, 0.0075],
        [0.15, 0.09, 0.0075],
        [0.015, 0.15, 0.0675],
      ].map((rgb) => rgb.map(Math.fround)),
    );
    // The other car signal of the same group still shows green.
    expect(colour(6)).toEqual([0.1, 1, 0.45].map(Math.fround));
    life.update(14, 0);
    expect(colour(2)).toEqual([0.15, 0.09, 0.0075].map(Math.fround));
    life.setPostPose("lamp", 0, new Matrix4(), true);
    expect(colour(0)).toEqual([0.15, 0.129, 0.093].map(Math.fround));
    life.setPostPose("lamp", 0, new Matrix4(), false);
    expect(colour(0)).toEqual([1, 0.86, 0.62].map(Math.fround));
  });

  it("moves the pole and both faces of a traffic sign within the merged meshes", () => {
    const { life } = setup();
    const position = (name: string) =>
      (life.group.getObjectByName(name) as Mesh).geometry.getAttribute(
        "position",
      ) as BufferAttribute;
    const zs = (name: string, near: number) => {
      const attribute = position(name);
      return Array.from({ length: attribute.count }, (_, i) => i)
        .filter((i) => Math.abs(attribute.getX(i) - near) < 0.6)
        .map((i) => +attribute.getZ(i).toFixed(4));
    };
    const pole = zs("Street furniture", 6);
    const faces = zs("Traffic signs", 6);
    const other = zs("Traffic signs", 4);
    life.setPostPose("sign", 1, shift, false);
    life.setPostPose("sign", 1, shift, false);
    expect(zs("Street furniture", 6)).toEqual(pole.map((z) => +(z + 1).toFixed(4)));
    expect(zs("Traffic signs", 6)).toEqual(faces.map((z) => +(z + 1).toFixed(4)));
    expect(zs("Traffic signs", 4)).toEqual(other);
    const normal = (life.group.getObjectByName("Traffic signs") as Mesh).geometry.getAttribute(
      "normal",
    ) as BufferAttribute;
    const first = faces.length * 0;
    const quarter = new Matrix4().makeRotationY(Math.PI / 2);
    life.setPostPose("sign", 0, quarter, false);
    // The front face of sign 0 pointed to +x; turned a quarter about +y it points to -z.
    expect(normal.getX(first)).toBeCloseTo(0, 6);
    expect(normal.getZ(first)).toBeCloseTo(-1, 6);
    life.setPostPose("sign", 9, shift, false);
  });
});
