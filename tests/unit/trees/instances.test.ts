// SPDX-License-Identifier: GPL-3.0-or-later
import { Quaternion, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { createTreeInstances } from "../../../src/trees/instances";
import type { TreeRecord } from "../../../src/trees/instances";

const records = [
  { x: -47.2, z: 15.1, height: 25, kind: 0 },
  { x: 16, z: -30, height: 25.01, kind: 0 },
  { x: 19, z: -31, height: 28, kind: 1 },
] as const satisfies readonly TreeRecord[];

describe("tree instances", () => {
  it("uses the supplied ground elevation and selects archetypes by kind and height", () => {
    const heightAt = vi.fn((x: number, z: number) => x + z);
    const instances = createTreeInstances(records, heightAt);
    expect(heightAt.mock.calls).toEqual([
      [-47.2, 15.1],
      [16, -30],
      [19, -31],
    ]);
    expect(instances.map(({ archetype }) => archetype)).toEqual(["spruce", "pine", "broadleaf"]);
    expect(instances.map(({ matrix }) => matrix.elements.slice(12, 15))).toEqual([
      [-47.2, -47.2 + 15.1, 15.1],
      [16, -14, -30],
      [19, -12, -31],
    ]);
  });

  it("varies yaw, width, lean and colour deterministically by position", () => {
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
  });
});
