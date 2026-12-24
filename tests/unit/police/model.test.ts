// SPDX-License-Identifier: GPL-3.0-or-later
import { Box3, Color, InstancedMesh, Matrix4, MeshStandardMaterial, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { HALF_LENGTH, HALF_WIDTH } from "../../../src/police/drive";
import {
  createPoliceModel,
  FLASH_SECONDS,
  letterQuads,
  LIVERY,
  POLICE_SHAPE,
  wordQuads,
} from "../../../src/police/model";

function parts() {
  const model = createPoliceModel();
  const meshes: InstancedMesh[] = [];
  model.group.traverse((part) => {
    if (part instanceof InstancedMesh) meshes.push(part as InstancedMesh);
  });
  return { model, meshes, body: meshes[0] as InstancedMesh, lamps: meshes.slice(1) };
}
const pose = { x: 10, y: 5, z: -20, heading: Math.PI / 2, speed: 0 };
const glow = (lamp: InstancedMesh | undefined) =>
  (lamp?.material as MeshStandardMaterial).emissiveIntensity;

describe("the police car model (REQ-051)", () => {
  it("costs at most 6 draw calls with its shadow and 6,000 triangles", () => {
    const { meshes } = parts();
    // Each mesh is drawn once for the camera and once into the shadow map if it casts one.
    const calls = meshes.reduce((sum, mesh) => sum + (mesh.castShadow ? 2 : 1), 0);
    const triangles = meshes.reduce(
      (sum, mesh) =>
        sum +
        ((mesh.geometry.index ?? mesh.geometry.getAttribute("position")).count / 3) *
          (mesh.castShadow ? 2 : 1),
      0,
    );
    expect(meshes).toHaveLength(3);
    expect(calls).toBe(4);
    // 268 triangles, of which the 244 of the body are drawn into the shadow map too.
    expect(triangles).toBe(512);
  });

  it("is hidden until it is placed, and again after the chase", () => {
    const { model, meshes } = parts();
    expect(model.group.visible).toBe(false);
    model.update([undefined, pose], true, 0);
    expect(model.group.visible).toBe(true);
    const placed = new Matrix4();
    for (const mesh of meshes) {
      expect([mesh.count, mesh.frustumCulled]).toEqual([1, false]);
      mesh.getMatrixAt(0, placed);
      const nose = new Vector3(0, 0, 1).applyMatrix4(placed);
      expect(nose.toArray()).toEqual([11, 5, expect.closeTo(-20, 5)]);
    }
    model.update([], true, 0);
    expect(model.group.visible).toBe(false);
  });

  it("draws four cars with the calls of one (REQ-061)", () => {
    const { model, meshes } = parts();
    model.update([pose, { ...pose, x: 20 }, undefined, { ...pose, x: 30 }], true, 0);
    const placed = new Matrix4();
    for (const mesh of meshes) {
      expect(mesh.count).toBe(3);
      mesh.getMatrixAt(2, placed);
      expect(new Vector3().setFromMatrixPosition(placed).x).toBe(30);
      expect(mesh.instanceMatrix.version).toBe(1);
    }
    expect(meshes[0]?.instanceMatrix.count).toBe(4);
  });

  it("stands on the ground and fits into the box of its collisions", () => {
    const box = new Box3();
    for (const { geometry } of parts().meshes) {
      geometry.computeBoundingBox();
      box.union(geometry.boundingBox as Box3);
    }
    expect(box.min.y).toBe(0);
    expect(box.max.y).toBeGreaterThan(POLICE_SHAPE.height + 0.1);
    expect(box.max.x).toBeLessThanOrEqual(HALF_WIDTH);
    expect(box.min.x).toBeGreaterThanOrEqual(-HALF_WIDTH);
    expect(box.max.z).toBeLessThanOrEqual(HALF_LENGTH);
    expect(box.min.z).toBeGreaterThanOrEqual(-HALF_LENGTH);
  });

  it("is silver with blue stripes and white letters", () => {
    const colours = parts().body.geometry.getAttribute("color");
    const count = (hex: number) => {
      const wanted = new Color(hex).toArray().map(Math.fround);
      let found = 0;
      for (let i = 0; i < colours.count; i++) {
        const own = [colours.getX(i), colours.getY(i), colours.getZ(i)];
        if (own.every((value, k) => value === wanted[k])) found += 1;
      }
      return found;
    };
    expect(count(LIVERY.silver)).toBeGreaterThan(30);
    // One stripe on each side and one across the bonnet, two triangles each.
    expect(count(LIVERY.blue)).toBe(3 * 6);
    // POLIZEI three times.
    const letters = wordQuads().length;
    expect(count(LIVERY.white)).toBe(3 * 6 * letters);
  });

  it("flashes its two blue lights in turn during a chase only", () => {
    const { model, lamps } = parts();
    const [left, right] = lamps;
    model.update([pose], true, 0);
    expect([glow(left) > 1, glow(right)]).toEqual([true, 0]);
    model.update([pose], true, FLASH_SECONDS);
    expect([glow(left), glow(right) > 1]).toEqual([0, true]);
    model.update([pose], true, 2 * FLASH_SECONDS);
    expect(glow(left)).toBeGreaterThan(1);
    model.update([pose], false, 0);
    expect([glow(left), glow(right)]).toEqual([0, 0]);
    // At most three flashes a second, so that they are safe to look at.
    expect(1 / FLASH_SECONDS).toBeLessThanOrEqual(3);
    for (const lamp of lamps) {
      const { r, g, b } = (lamp.material as MeshStandardMaterial).emissive;
      expect(b).toBeGreaterThan(4 * Math.max(r, g));
    }
  });
});

describe("the word POLIZEI (REQ-051)", () => {
  it("draws each letter inside a unit cell", () => {
    for (const letter of "POLIZE") {
      const quads = letterQuads(letter);
      expect(quads.length).toBeGreaterThan(0);
      for (const [u, v] of quads.flat()) {
        expect(u).toBeGreaterThanOrEqual(0);
        expect(u).toBeLessThanOrEqual(1);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
    expect(letterQuads("X")).toEqual([]);
  });

  it("puts the letters side by side from left to right", () => {
    const quads = wordQuads();
    const us = quads.flat().map(([u]) => u);
    expect([Math.min(...us), Math.max(...us)]).toEqual([0, expect.closeTo(1 - 0.4 / 8.8, 9)]);
    // P comes first: its upright takes the whole height at the left edge.
    expect(quads[0]?.map(([u, v]) => [u === 0, v])).toEqual([
      [true, 0],
      [false, 0],
      [false, 1],
      [true, 1],
    ]);
  });

  it("reads the right way round on both sides and on the bonnet", () => {
    const { geometry } = parts().body;
    const place = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const colour = geometry.getAttribute("color");
    /** The corners of the letters on the faces that point along `out`, from 0 to 1. */
    const read = (out: Vector3, right: Vector3, up: Vector3) => {
      const spots: [number, number][] = [];
      const at = new Vector3();
      for (let i = 0; i < place.count; i++) {
        if (colour.getX(i) !== 1 || colour.getY(i) !== 1) continue;
        if (at.fromBufferAttribute(normal, i).dot(out) < 0.99) continue;
        at.fromBufferAttribute(place, i);
        spots.push([at.dot(right), at.dot(up)]);
      }
      return spread(spots);
    };
    /** Moves and scales points to 0..1 on both axes and lists each one once. */
    const spread = (spots: readonly (readonly [number, number])[]) => {
      const [us, vs] = [spots.map(([u]) => u), spots.map(([, v]) => v)];
      const scale = (value: number, all: number[]) =>
        ((value - Math.min(...all)) / (Math.max(...all) - Math.min(...all))).toFixed(3);
      return [...new Set(spots.map(([u, v]) => `${scale(u, us)} ${scale(v, vs)}`))].sort();
    };
    const wanted = spread(wordQuads().flat());
    expect(wanted.length).toBeGreaterThan(40);
    const [x, y, z] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
    const back = z.clone().negate();
    // From the left side, from the right side, and from the front onto the bonnet.
    expect(read(x, back, y)).toEqual(wanted);
    expect(read(x.clone().negate(), z, y)).toEqual(wanted);
    expect(read(y, x, back)).toEqual(wanted);
  });
});
