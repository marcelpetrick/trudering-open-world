// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createTreeGeometry, treeArchetypes } from "../../../src/trees/geometry";

describe("tree geometry", () => {
  it.each([
    ["spruce", 192],
    ["broadleaf", 352],
    ["pine", 192],
  ] as const)(
    "builds a low-poly %s one unit tall with vertex colours",
    (archetype, expectedTriangles) => {
      expect(treeArchetypes).toContain(archetype);
      const geometry = createTreeGeometry(archetype);
      geometry.computeBoundingBox();
      expect(geometry.boundingBox?.min.y).toBe(0);
      expect(geometry.boundingBox?.max.y).toBe(1);

      const positions = geometry.getAttribute("position");
      const triangles = (geometry.index?.count ?? positions.count) / 3;
      expect(triangles).toBe(expectedTriangles);
      expect(triangles).toBeGreaterThanOrEqual(150);
      expect(triangles).toBeLessThanOrEqual(400);
      const colours = geometry.getAttribute("color");
      expect(colours.itemSize).toBe(3);
      expect(colours.count).toBe(positions.count);
      expect(new Set(colours.array).size).toBeGreaterThan(6);
      const repeated = createTreeGeometry(archetype);
      expect(repeated.getAttribute("position").array).toEqual(positions.array);
      expect(repeated.getAttribute("color").array).toEqual(colours.array);
    },
  );
});
