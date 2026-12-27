// SPDX-License-Identifier: GPL-3.0-or-later
import { Frustum, Matrix4, PerspectiveCamera } from "three";
import { describe, expect, it } from "vitest";
import { packInstances, writeTransform } from "../../../src/cars/instances";

describe("NPC instance packing", () => {
  it("writes a turn about y and a position as a three.js matrix", () => {
    const target = new Float32Array(32);
    writeTransform(target, 1, 1, 2, 3, Math.PI / 2);
    const expected = new Matrix4().makeRotationY(Math.PI / 2).setPosition(1, 2, 3);
    expect(Array.from(target.subarray(16))).toEqual(Array.from(expected.elements).map(Math.fround));
  });

  it("packs only what is near enough and inside the view", () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 1000);
    camera.position.set(0, 2, 0);
    camera.lookAt(0, 2, -10);
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const items = [
      { x: 0, y: 0, z: -20 },
      { x: 0, y: 0, z: 20 },
      { x: 0, y: 0, z: -400 },
      { x: 3, y: 0, z: -30 },
    ];
    const written: number[] = [];
    const count = packInstances(items, camera.position, frustum, 250, 3, (item, slot) => {
      written.push(items.indexOf(item), slot);
    });
    expect(count).toBe(2);
    expect(written).toEqual([0, 0, 3, 1]);
    expect(packInstances(items, camera.position, undefined, 250, 3, () => undefined)).toBe(3);
  });

  it("stops when all places are taken, and what is out of reach takes none", () => {
    const items = [400, 1, 2, 3].map((x) => ({ x, y: 0, z: 0 }));
    const packed = (most: number) => {
      const written: number[] = [];
      const write = ({ x }: { x: number }) => written.push(x);
      expect(packInstances(items, { x: 0, z: 0 }, undefined, 250, 3, write, most)).toBe(
        written.length,
      );
      return written;
    };
    expect([0, 2, 3, 4].map(packed)).toEqual([[], [1, 2], [1, 2, 3], [1, 2, 3]]);
  });
});
