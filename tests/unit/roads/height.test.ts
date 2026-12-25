// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from "vitest";
import { heightAt } from "../../../src/game/terrainHeight";
import { DRAPE_TOLERANCE, EXACT, drapeMesh, terrainTriangleHeight } from "../../../src/roads/drape";
import { parseRoads } from "../../../src/roads/format";
import { createRoadQueries, surfaceHeight } from "../../../src/roads/height";
import { drawnSurface } from "./drawn";
import { bumpyField, fixtureBuffer } from "./fixture";

const n = (values: ArrayLike<number>, index: number) => values[index] ?? 0;

describe("road contact height", () => {
  const roads = parseRoads(fixtureBuffer());
  const field = bumpyField();
  const { heightAt: roadAt } = createRoadQueries(roads.meshes, field);

  it.each([EXACT, DRAPE_TOLERANCE])(
    "matches the highest drawn surface within $below m below and $above m above",
    (tolerance) => {
      const drawnAt = drawnSurface(roads.meshes, field, tolerance);
      let checked = 0;
      // Probe the centre of every drawn triangle, paint included.
      for (const mesh of roads.meshes) {
        const { positions: p, indices } = drapeMesh(mesh, field, tolerance);
        for (let t = 0; t < indices.length; t += 3) {
          const [a = 0, b = 0, c = 0] = indices.subarray(t, t + 3);
          const x = (n(p, 3 * a) + n(p, 3 * b) + n(p, 3 * c)) / 3;
          const z = (n(p, 3 * a + 2) + n(p, 3 * b + 2) + n(p, 3 * c + 2)) / 3;
          const drawn = drawnAt(x, z) ?? Number.NaN;
          const query = roadAt(x, z) ?? Number.NaN;
          const error = drawn - query;
          expect(
            error >= -tolerance.below - 1e-4 && error <= tolerance.above + 1e-4,
            `${mesh.material} at ${x}, ${z}: drawn ${drawn}, contact ${query}`,
          ).toBe(true);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(100);
    },
  );

  it("gives the carriageway, the raised sidewalk and nothing off the road", () => {
    // Main road: 6 m wide along z = 0, sidewalks from 3 m to 4.8 m, kerb stone 15 cm.
    expect(roadAt(-30, 0)).toBeCloseTo(terrainTriangleHeight(field, -30, 0) + 0.03, 4);
    expect(roadAt(-30, 4)).toBeCloseTo(terrainTriangleHeight(field, -30, 4) + 0.15, 4);
    expect(roadAt(-30, 20)).toBeUndefined();
  });

  it("falls back to the drawn terrain triangle off the road", () => {
    const groundAt = surfaceHeight(roadAt, field);
    // A cell whose four corners do not lie in one plane: bilinear and triangle heights differ.
    expect(roadAt(-29.5, -9.5)).toBeUndefined();
    expect(groundAt(-29.5, -9.5)).toBe(terrainTriangleHeight(field, -29.5, -9.5));
    expect(groundAt(-29.5, -9.5)).toBeCloseTo(
      10.3 + 0.25 * (10.37 - 10.3) + 0.25 * (10.43 - 10.3),
      6,
    );
    expect(Math.abs(groundAt(-29.5, -9.5) - heightAt(field, -29.5, -9.5))).toBeCloseTo(0.03125, 6);
    expect(groundAt(-30, 0)).toBeCloseTo(terrainTriangleHeight(field, -30, 0) + 0.03, 4);
  });
});

describe("road surface query", () => {
  const { meshes } = parseRoads(fixtureBuffer());
  const field = bumpyField();

  it("checks overlapping candidates without mapping temporary coordinate arrays", () => {
    const face = {
      x: 0,
      z: 0,
      positions: new Float32Array([0, 0, 0, 2, 2, 0]),
      indices: new Uint32Array([0, 1, 2]),
    };
    const query = createRoadQueries(
      [
        { ...face, material: "paint", lifts: new Float32Array([0.125, 0.125, 0.125]) },
        { ...face, material: "grass", lifts: new Float32Array([0.25, 0.5, 0.25]) },
        { ...face, material: "paint", lifts: new Float32Array([0.25, 0.5, 0.25]) },
      ],
      field,
    );
    const maps = vi.spyOn(Array.prototype, "map");
    try {
      const height = query.heightAt(0.5, 0.5);
      const surface = query.surfaceAt(0.5, 0.5);
      const mappings = maps.mock.calls.length;
      expect(height).toBe(terrainTriangleHeight(field, 0.5, 0.5) + 0.3125);
      expect(surface).toBe("other");
      expect(mappings).toBe(0);
    } finally {
      maps.mockRestore();
    }
  });

  it("classifies the road, sidewalk, kerb, tile seam and outside points", () => {
    const { surfaceAt } = createRoadQueries(meshes, field);
    expect(surfaceAt(-30, 0)).toBe("carriageway");
    expect(surfaceAt(-30, 4)).toBe("sidewalk");
    expect(surfaceAt(-30, 3.05)).toBe("sidewalk");
    expect(surfaceAt(0, 0)).toBe("carriageway");
    expect(surfaceAt(-30, 20)).toBe("other");
  });

  it("distinguishes walking asphalt and raised grass from the carriageway", () => {
    const face = {
      x: 0,
      z: 0,
      positions: new Float32Array([0, 0, 0, 2, 2, 0]),
      lifts: new Float32Array([0.15, 0.15, 0.15]),
      indices: new Uint32Array([0, 1, 2]),
    };
    expect(
      createRoadQueries(
        [{ ...face, material: "asphalt", across: new Float32Array(6) }],
        field,
      ).surfaceAt(0.5, 0.5),
    ).toBe("sidewalk");
    expect(createRoadQueries([{ ...face, material: "grass" }], field).surfaceAt(0.5, 0.5)).toBe(
      "other",
    );
    expect(createRoadQueries([], field).surfaceAt(0.5, 0.5)).toBe("other");
  });

  it("tells a verge, a street and ground without any road surface apart in one search (REQ-081)", () => {
    const face = {
      ...{ x: 0, z: 0, indices: new Uint32Array([0, 1, 2]) },
      positions: new Float32Array([0, 0, 0, 2, 2, 0]),
    };
    const low = new Float32Array([0.05, 0.05, 0.05]);
    const high = new Float32Array([0.15, 0.15, 0.15]);
    const verge = { ...face, material: "grass", lifts: low } as const;
    expect(createRoadQueries([verge], field).coverAt(0.5, 0.5)).toBe("other");
    expect(createRoadQueries([verge], field).coverAt(9, 9)).toBeUndefined();
    // The sidewalk on top of it wins.
    const walk = { ...face, material: "paving", lifts: high } as const;
    expect(createRoadQueries([verge, walk], field).coverAt(0.5, 0.5)).toBe("sidewalk");
  });

  it("uses zero for missing vertex data and for asphalt without a lane width", () => {
    const { heightAt, surfaceAt } = createRoadQueries(
      [
        {
          x: 0,
          z: 0,
          material: "asphalt",
          positions: new Float32Array([0, 2, 2, 0]),
          lifts: new Float32Array([0.25, 0.5]),
          indices: new Uint32Array([2, 1, 0, 1, 2]),
        },
      ],
      field,
    );
    // Both triangles cover the origin using the absent vertex's zero coordinates and lift.
    expect(heightAt(0, 0)).toBe(terrainTriangleHeight(field, 0, 0));
    expect(heightAt(0.5, 0.5)).toBe(terrainTriangleHeight(field, 0.5, 0.5) + 0.1875);
    expect(surfaceAt(0.5, 0.5)).toBe("sidewalk");
    expect(heightAt(1.5, 1.5)).toBeUndefined();
  });
});
