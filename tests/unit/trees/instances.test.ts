// SPDX-License-Identifier: GPL-3.0-or-later
import { Quaternion, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { createBushRecords, createTreeInstances } from "../../../src/trees/instances";
import type { TreeRecord } from "../../../src/trees/instances";
import { fraction } from "../../../src/trees/random";
import { pickVariant } from "../../../src/trees/variants";

const records = [
  { x: -47.2, z: 15.1, height: 25, kind: 0 },
  { x: 16, z: -30, height: 25.01, kind: 0 },
  { x: 19, z: -31, height: 28, kind: 1 },
] as const satisfies readonly TreeRecord[];

describe("tree instances", () => {
  it("places short bushes beside selected trunks only where there is room", () => {
    const parents = [0, 4, 11].map((x) => ({ x, z: 0, height: 12, kind: 1 as const }));
    const clear = vi.fn((x: number) => x < 10);
    const bushes = createBushRecords(parents, clear);
    expect(clear.mock.calls).toEqual([
      [8.987505308314471, -0.21494947655352115, 1.1575698669650591],
      [12.254897811907183, 4.096604419701964, 1.3956629504682496],
    ]);
    expect(bushes).toEqual([
      { kind: "bush", x: 8.987505308314471, z: -0.21494947655352115, height: 1.1575698669650591 },
    ]);
    const [instance] = createTreeInstances(bushes, () => 10);
    expect(instance?.variant).toBe(7);
    expect(instance?.matrix.elements[13]).toBe(10);
    expect(instance?.centre.y).toBe(10.57878493348253);
    expect(createBushRecords([{ x: 4, z: 0, height: 12, kind: 0 }], clear)).toEqual([]);
  });
  it("uses the supplied ground elevation and picks the variant by kind, height and seed", () => {
    const heightAt = vi.fn((x: number, z: number) => x + z);
    const instances = createTreeInstances(records, heightAt);
    expect(heightAt.mock.calls).toEqual([
      [-47.2, 15.1],
      [16, -30],
      [19, -31],
    ]);
    instances.forEach(({ variant }, index) => {
      const { x, z, height, kind } = records[index] as TreeRecord;
      const seed = Math.imul(Math.round(x * 100), 0x85ebca6b) ^ Math.round(z * 100);
      expect(variant).toBe(pickVariant(kind, height, fraction(seed, 6)));
    });
    expect(instances.map(({ variant }) => variant)[1]).toBe(6);
    expect(instances.map(({ matrix }) => matrix.elements.slice(12, 15))).toEqual([
      [-47.2, -47.2 + 15.1, 15.1],
      [16, -14, -30],
      [19, -12, -31],
    ]);
    // The level of detail is chosen by the distance to the middle of the tree.
    expect(instances.map(({ centre }) => centre.toArray())).toEqual([
      [-47.2, -47.2 + 15.1 + 12.5, 15.1],
      [16, -14 + 12.505, -30],
      [19, -12 + 14, -31],
    ]);
  });

  it("draws a known species whatever the height and seed say", () => {
    const known = records.map((record) => ({ ...record, variant: 12 }));
    expect(createTreeInstances(known, () => 0).map(({ variant }) => variant)).toEqual([12, 12, 12]);
  });

  it("varies yaw, width, lean and tint deterministically by position", () => {
    const heightAt = () => 0;
    const copies = records.map(({ x, z }) => ({ x, z, height: 20, kind: 0 }) as const);
    const instances = createTreeInstances(copies, heightAt);
    expect(instances).toEqual(createTreeInstances(copies, heightAt));
    expect(instances).toEqual(createTreeInstances([...copies].reverse(), heightAt).reverse());

    const headings: number[] = [];
    const scales: Vector3[] = [];
    for (const { matrix } of instances) {
      const orientation = new Quaternion();
      const scale = new Vector3();
      matrix.decompose(new Vector3(), orientation, scale);
      const right = new Vector3(1, 0, 0).applyQuaternion(orientation);
      headings.push(Math.atan2(right.z, right.x));
      scales.push(scale);
      expect(scale.y).toBeCloseTo(20, 10);
      expect(scale.x).toBeCloseTo(scale.z, 10);
      expect(scale.x).toBeGreaterThanOrEqual(20 * 0.88);
      expect(scale.x).toBeLessThanOrEqual(20 * 1.12);
      const up = new Vector3(0, 1, 0);
      const lean = up.angleTo(up.clone().applyQuaternion(orientation));
      expect(lean).toBeGreaterThan(0);
      expect(lean).toBeLessThan(Math.PI / 60);
    }
    expect(new Set(headings).size).toBe(3);
    expect(new Set(scales.map(({ x }) => x)).size).toBe(3);
    const shades = instances.map(({ colour }) => colour.getHSL({ h: 0, s: 0, l: 0 }));
    expect(new Set(shades.map(({ h }) => h)).size).toBe(3);
    expect(new Set(shades.map(({ l }) => l)).size).toBe(3);
    for (const { h, s, l } of shades) {
      // A pale green-yellow tint: the leaf atlas carries the colour.
      expect(h).toBeGreaterThanOrEqual(0.16);
      expect(h).toBeLessThanOrEqual(0.34);
      expect(s).toBeCloseTo(0.25, 5);
      expect(l).toBeGreaterThanOrEqual(0.82);
      expect(l).toBeLessThanOrEqual(0.98);
    }
  });
});
