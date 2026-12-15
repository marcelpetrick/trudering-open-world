// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { MeshBuilder, yawFor } from "../../../src/street/geometry";

const RED = [1, 0, 0] as const;

describe("mesh builder", () => {
  it("turns a heading into a three.js yaw that points local +z along it", () => {
    for (const heading of [0, 1, -2.5]) {
      const yaw = yawFor(heading);
      expect(Math.sin(yaw)).toBeCloseTo(Math.cos(heading), 12);
      expect(Math.cos(yaw)).toBeCloseTo(Math.sin(heading), 12);
    }
  });

  it("builds a box with 24 flat-shaded corners and 12 outward triangles", () => {
    const builder = new MeshBuilder();
    builder.box([10, 1, 20], [2, 2, 4], yawFor(0), RED);
    const geometry = builder.geometry();
    expect(geometry.getAttribute("position").count).toBe(24);
    expect(geometry.getIndex()?.count).toBe(36);
    geometry.computeBoundingBox();
    // Heading 0 points the 4 m depth along +x.
    expect(geometry.boundingBox?.min.toArray().map((v) => +v.toFixed(6))).toEqual([8, 0, 19]);
    expect(geometry.boundingBox?.max.toArray().map((v) => +v.toFixed(6))).toEqual([12, 2, 21]);
    expect(Array.from(geometry.getAttribute("color").array.slice(0, 3))).toEqual([1, 0, 0]);
    expect(builder.triangles).toBe(12);
  });

  it("leaves out the box faces it is asked to", () => {
    const builder = new MeshBuilder();
    builder.box([0, 0, 0], [1, 1, 4], yawFor(0), RED, ["front", "back", "bottom"]);
    expect(builder.triangles).toBe(6);
    const geometry = builder.geometry();
    expect(geometry.getAttribute("position").count).toBe(12);
    // Heading 0 points the 4 m depth along +x: no face looks along x or down.
    const normal = geometry.getAttribute("normal");
    const normals = Array.from({ length: 12 }, (_, i) => [normal.getX(i), normal.getY(i)]);
    expect(normals.every(([x, y]) => Math.abs(x as number) < 1e-12 && y !== -1)).toBe(true);
    expect(normals.filter(([, y]) => y === 1)).toHaveLength(4);
  });

  it("winds every box face outward", () => {
    const builder = new MeshBuilder();
    builder.box([0, 0, 0], [1, 1, 1], 0.3, RED);
    const geometry = builder.geometry();
    const position = geometry.getAttribute("position");
    const index = geometry.getIndex()?.array ?? [];
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [index[t], index[t + 1], index[t + 2]].map((i) => [
        position.getX(i as number),
        position.getY(i as number),
        position.getZ(i as number),
      ]) as [number[], number[], number[]];
      const u = a.map((v, k) => (b[k] as number) - v);
      const w = a.map((v, k) => (c[k] as number) - v);
      const normal = [
        (u[1] as number) * (w[2] as number) - (u[2] as number) * (w[1] as number),
        (u[2] as number) * (w[0] as number) - (u[0] as number) * (w[2] as number),
        (u[0] as number) * (w[1] as number) - (u[1] as number) * (w[0] as number),
      ];
      const centre = [0, 1, 2].map(
        (k) => ((a[k] as number) + (b[k] as number) + (c[k] as number)) / 3,
      );
      const outward = normal.reduce((sum, v, k) => sum + v * (centre[k] as number), 0);
      expect(outward).toBeGreaterThan(0);
    }
  });

  it("builds an open 8-sided cylinder from its base", () => {
    const builder = new MeshBuilder();
    builder.cylinder([1, 2, 3], 0.5, 6, RED);
    const geometry = builder.geometry();
    expect(geometry.getAttribute("position").count).toBe(18);
    expect(geometry.getIndex()?.count).toBe(48);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.min.y).toBe(2);
    expect(geometry.boundingBox?.max.y).toBe(8);
    expect(geometry.getAttribute("normal").getY(0)).toBe(0);
  });

  it("builds a textured quad facing its heading", () => {
    const builder = new MeshBuilder();
    builder.quad([0, 2, 0], 0, [1, 1], [0.5, 0, 0.25, 1]);
    const geometry = builder.geometry();
    expect(geometry.getAttribute("normal").getX(0)).toBeCloseTo(1, 12);
    expect(Array.from(geometry.getAttribute("uv").array)).toEqual([
      0.5, 0, 0.75, 0, 0.75, 1, 0.5, 1,
    ]);
    // Seen from +x (looking toward -x), u grows to the viewer's right, which is -z.
    expect(geometry.getAttribute("position").getZ(1)).toBeCloseTo(-0.5, 12);
  });
});
