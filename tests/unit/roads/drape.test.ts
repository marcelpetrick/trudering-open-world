// SPDX-License-Identifier: GPL-3.0-or-later
import { PlaneGeometry } from "three";
import { describe, expect, it } from "vitest";
import { parseTerrain, type TerrainGrid } from "../../../src/game/terrainHeight";
import {
  DRAPE_TOLERANCE,
  EXACT,
  drapeEdges,
  drapeMesh,
  terrainTriangleHeight,
  type Draped,
} from "../../../src/roads/drape";
import { parseRoads, type RoadMesh } from "../../../src/roads/format";
import { bumpyField, fixtureBuffer } from "./fixture";

const n = (values: ArrayLike<number>, index: number) => values[index] ?? 0;

// The 3 x 2 fixture of terrainHeight.test.ts.
const grid: TerrainGrid = { width: 3, height: 2, step: 2, xMin: -2, zMin: 10, heightUnit: 0.01 };
function bytes(values: number[]) {
  const data = new DataView(new ArrayBuffer(values.length * 2));
  values.forEach((value, index) => data.setUint16(index * 2, value, true));
  return data.buffer;
}
const small = parseTerrain(grid, bytes([100, 200, 300, 500, 900, 700]));

function triangleArea(p: Float32Array, a: number, b: number, c: number) {
  return (
    ((n(p, 3 * b) - n(p, 3 * a)) * (n(p, 3 * c + 2) - n(p, 3 * a + 2)) -
      (n(p, 3 * b + 2) - n(p, 3 * a + 2)) * (n(p, 3 * c) - n(p, 3 * a))) /
    2
  );
}

describe("terrainTriangleHeight", () => {
  it("splits each cell along the same diagonal as three.js PlaneGeometry", () => {
    // PlaneGeometry builds the faces (a, b, d) and (b, c, d) of each quad: the diagonal
    // runs from b (south-west after rotateX) to d (north-east).
    const plane = new PlaneGeometry(2, 2, 1, 1);
    expect(Array.from(plane.index?.array ?? [])).toEqual([0, 2, 1, 2, 3, 1]);
    // Bilinear would give 4.25 at the cell centre; the triangle split gives 3.5.
    expect(terrainTriangleHeight(small, -1, 11)).toBeCloseTo(3.5, 10);
    expect(terrainTriangleHeight(small, -1.5, 10.5)).toBeCloseTo(2.25, 10);
    expect(terrainTriangleHeight(small, -0.5, 11.5)).toBeCloseTo(6.25, 10);
    expect(terrainTriangleHeight(small, 2, 12)).toBeCloseTo(7, 10);
    expect(terrainTriangleHeight(small, 50, -50)).toBeCloseTo(3, 10);
  });
});

const square: RoadMesh = {
  x: 0,
  z: 0,
  material: "asphalt",
  // One triangle over two cells: (-2, 10), (2, 10), (-2, 12), facing up (clockwise in x-z).
  positions: new Float32Array([-2, 10, -2, 12, 2, 10]),
  lifts: new Float32Array([0.03, 0.03, 0.15]),
  indices: new Uint32Array([0, 1, 2]),
};

describe("drapeMesh", () => {
  it("cuts a triangle along the terrain triangles and adds the lift", () => {
    const draped = drapeMesh(square, small, EXACT);
    const p = draped.positions;
    let area = 0;
    for (let t = 0; t < draped.indices.length; t += 3) {
      const [a = 0, b = 0, c = 0] = draped.indices.subarray(t, t + 3);
      // Every piece faces up and lies inside one terrain triangle.
      expect(triangleArea(p, a, b, c)).toBeLessThan(0);
      area -= triangleArea(p, a, b, c);
    }
    expect(area).toBeCloseTo(4, 10);
    for (let v = 0; v < p.length / 3; v++) {
      const [x = 0, y = 0, z = 0] = p.subarray(3 * v, 3 * v + 3);
      const lift = 0.03 + (0.12 * (x + 2)) / 4;
      expect(y).toBeCloseTo(terrainTriangleHeight(small, x, z) + lift, 5);
    }
    // The cut adds the grid vertex at (0, 10) and the diagonal points.
    expect(p.length / 3).toBeGreaterThan(3);
  });

  it("keeps each piece flat on the terrain triangle below it", () => {
    const roads = parseRoads(fixtureBuffer());
    const field = bumpyField();
    for (const mesh of roads.meshes) {
      const draped = drapeMesh(mesh, field, EXACT);
      const p = draped.positions;
      for (let t = 0; t < draped.indices.length; t += 3) {
        const [a = 0, b = 0, c = 0] = draped.indices.subarray(t, t + 3);
        expect(triangleArea(p, a, b, c)).toBeLessThan(0);
        // The centroid height equals terrain + lift interpolated, as the corners do.
        const cx = (n(p, 3 * a) + n(p, 3 * b) + n(p, 3 * c)) / 3;
        const cz = (n(p, 3 * a + 2) + n(p, 3 * b + 2) + n(p, 3 * c + 2)) / 3;
        const cy = (n(p, 3 * a + 1) + n(p, 3 * b + 1) + n(p, 3 * c + 1)) / 3;
        const lift = cy - terrainTriangleHeight(field, cx, cz);
        expect(lift).toBeGreaterThan(0.029);
        expect(lift).toBeLessThan(0.151);
      }
    }
  });

  it("drops parts outside the terrain grid", () => {
    const far = { ...square, positions: new Float32Array([500, 500, 500, 502, 502, 500]) };
    expect(drapeMesh(far, small).indices.length).toBe(0);
  });
});

describe("drapeEdges", () => {
  it("builds vertical faces split at the terrain grid, facing left of the run", () => {
    const run = {
      points: new Float32Array([-2, 11, 2, 11]),
      tops: new Float32Array([0.15, 0.15]),
      bottom: 0.03,
    };
    const faces = drapeEdges([run], small, EXACT);
    const p = faces.positions;
    // Splits at x = 0 (grid line) and at the two diagonals: 5 points, top and bottom.
    expect(p.length / 3).toBe(10);
    for (let v = 0; v < 5; v++) {
      const [x = 0, top = 0, z = 0] = p.subarray(6 * v, 6 * v + 3);
      const bottom = n(p, 6 * v + 4);
      expect(z).toBe(11);
      expect(top).toBeCloseTo(terrainTriangleHeight(small, x, z) + 0.15, 5);
      expect(bottom).toBeCloseTo(terrainTriangleHeight(small, x, z) + 0.03, 5);
    }
    // The run goes east (+x): the raised side is at -z and the faces point to +z.
    const [a = 0, b = 0, c = 0] = faces.indices.subarray(0, 3);
    const ux = n(p, 3 * b) - n(p, 3 * a);
    const uy = n(p, 3 * b + 1) - n(p, 3 * a + 1);
    const vx = n(p, 3 * c) - n(p, 3 * a);
    const vy = n(p, 3 * c + 1) - n(p, 3 * a + 1);
    expect(Math.sign(ux * vy - uy * vx)).toBe(1);
    expect(faces.indices.length).toBe(4 * 2 * 3);
  });

  it("skips a run that collapses to one point", () => {
    const run = {
      points: new Float32Array([0, 11, 0, 11]),
      tops: new Float32Array([0.15, 0.15]),
      bottom: -0.2,
    };
    expect(drapeEdges([run], small).indices.length).toBe(0);
  });
});

/** A field of size x size vertices, 2 m apart from (-60, -60), heights in cm from height(col, row). */
function field(size: number, height: (col: number, row: number) => number) {
  const data = new DataView(new ArrayBuffer(size * size * 2));
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++)
      data.setUint16(2 * (row * size + col), height(col, row), true);
  }
  return parseTerrain(
    { width: size, height: size, step: 2, xMin: -60, zMin: -60, heightUnit: 0.01 },
    data.buffer,
  );
}

/** Drawn height at (x, z): the draped triangle that holds the point, or undefined. */
function drawnAt(draped: Draped, x: number, z: number) {
  const p = draped.positions;
  for (let t = 0; t < draped.indices.length; t += 3) {
    const [a = 0, b = 0, c = 0] = draped.indices.subarray(t, t + 3);
    const [ax, az, bx, bz, cx, cz] = [3 * a, 3 * a + 2, 3 * b, 3 * b + 2, 3 * c, 3 * c + 2].map(
      (k) => n(p, k),
    ) as [number, number, number, number, number, number];
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
    const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
    if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9) {
      return u * n(p, 3 * a + 1) + v * n(p, 3 * b + 1) + (1 - u - v) * n(p, 3 * c + 1);
    }
  }
  return undefined;
}

// One large triangle, 40 m by 30 m, facing up, with a lift of 3 cm.
const large: RoadMesh = {
  x: 0,
  z: 0,
  material: "asphalt",
  positions: new Float32Array([-20, -10, -20, 20, 20, -10]),
  lifts: new Float32Array([0.03, 0.03, 0.03]),
  indices: new Uint32Array([0, 1, 2]),
};

describe("coarse drape", () => {
  it.each([
    ["reversed winding", [-59, -59, -58, -59, -59, -58]],
    ["on the outer grid edge", [-56, -60, -56, -58, -56, -56]],
  ] as const)("omits a triangle with %s", (_reason, positions) => {
    const mesh = { ...large, positions: new Float32Array(positions) };
    const result = drapeMesh(
      mesh,
      field(3, () => 1000),
    );
    expect(result.positions).toEqual(new Float32Array());
    expect(result.indices).toEqual(new Uint32Array());
  });

  it("keeps a triangle whole on a planar slope", () => {
    const slope = field(61, (col, row) => 1000 + 5 * col + 3 * row);
    expect(drapeMesh(large, slope).indices.length).toBe(3);
    expect(drapeMesh(large, slope, EXACT).indices.length).toBe(3);
  });

  it("splits only around a bump larger than the tolerance and stays within it", () => {
    // Flat at 10 m with one vertex 5 cm up at (0, 0) and one 1 cm up at (-10, 10).
    const bump = field(61, (col, row) =>
      col === 30 && row === 30 ? 1005 : col === 25 && row === 35 ? 1001 : 1000,
    );
    const draped = drapeMesh(large, bump);
    const triangles = draped.indices.length / 3;
    expect(triangles).toBeGreaterThan(1);
    expect(triangles).toBeLessThan(100);
    let checked = 0;
    for (let x = -20; x <= 20; x += 2) {
      for (let z = -10; z <= 20; z += 2) {
        const drawn = drawnAt(draped, x, z);
        if (drawn === undefined) continue;
        const exact = terrainTriangleHeight(bump, x, z) + 0.03;
        expect(drawn - exact).toBeGreaterThanOrEqual(-DRAPE_TOLERANCE.below - 1e-6);
        expect(drawn - exact).toBeLessThanOrEqual(DRAPE_TOLERANCE.above + 1e-6);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
    // The 5 cm bump becomes a vertex; the 1 cm one is within the tolerance and does not.
    expect(drawnAt(draped, 0, 0)).toBeCloseTo(10.05 + 0.03, 6);
    expect(drawnAt(draped, -10, 10)).toBeCloseTo(10.03, 6);
    expect(DRAPE_TOLERANCE).toEqual({ above: 0.02, below: 0.01 });
  });

  it("interpolates the offset across the road at new vertices", () => {
    const bump = field(61, (col, row) => (col === 30 && row === 30 ? 1005 : 1000));
    const withAcross = { ...large, across: new Float32Array([-2, 3, 4, 3, 1, 3]) };
    const draped = drapeMesh(withAcross, bump);
    const across = draped.across ?? new Float32Array();
    expect(across.length).toBe((2 * draped.positions.length) / 3);
    const p = draped.positions;
    for (let v = 0; v < p.length / 3; v++) {
      // Linear in x and z: offset = -2 + 6 * (z + 10) / 30 + 3 * (x + 20) / 40.
      const x = n(p, 3 * v);
      const z = n(p, 3 * v + 2);
      expect(n(across, 2 * v)).toBeCloseTo(-2 + (6 * (z + 10)) / 30 + (3 * (x + 20)) / 40, 4);
      expect(n(across, 2 * v + 1)).toBeCloseTo(3, 6);
    }
    expect(drapeMesh(large, bump).across).toBeUndefined();
  });

  it("joins the kerb face to a coarse sidewalk over a small bend", () => {
    const bend = field(61, (col, row) => (col === 30 && row === 25 ? 1001 : 1000));
    const sidewalk = drapeMesh({ ...large, lifts: new Float32Array([0.15, 0.15, 0.15]) }, bend);
    expect(sidewalk.indices.length / 3).toBeGreaterThan(1);
    expect(sidewalk.indices.length / 3).toBeLessThan(120);
    const face = drapeEdges(
      [
        {
          points: new Float32Array([20, -10, -20, -10]),
          tops: new Float32Array([0.15, 0.15]),
          bottom: 0.03,
        },
      ],
      bend,
    );
    expect(face.indices.length / 3).toBe(8);
    for (let k = 0; k < face.positions.length; k += 6) {
      const [x = 0, y = 0, z = 0] = face.positions.subarray(k, k + 3);
      expect(drawnAt(sidewalk, x, z)).toBeCloseTo(y, 6);
    }
    expect(drawnAt(sidewalk, 0, -10)).toBeCloseTo(10.16, 6);
  });

  it("keeps the paint above the drawn asphalt", () => {
    const roads = parseRoads(fixtureBuffer());
    const bumpy = bumpyField();
    const asphalt = roads.meshes
      .filter((mesh) => mesh.material === "asphalt")
      .map((mesh) => drapeMesh(mesh, bumpy));
    let checked = 0;
    for (const mesh of roads.meshes.filter((m) => m.material === "paint")) {
      const p = drapeMesh(mesh, bumpy, EXACT).positions;
      for (let v = 0; v < p.length / 3; v++) {
        for (const surface of asphalt) {
          const below = drawnAt(surface, n(p, 3 * v), n(p, 3 * v + 2));
          if (below === undefined) continue;
          expect(n(p, 3 * v + 1) - below).toBeGreaterThan(0.004);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });
});

it("keeps a flat kerb along the terrain diagonal and skips a repeated point", () => {
  const face = drapeEdges(
    [
      {
        points: new Float32Array([-60, -58, -60, -58, -58, -60]),
        tops: new Float32Array([0.25, 0.25, 0.25]),
        bottom: 0,
      },
    ],
    field(3, () => 1000),
  );
  expect([...face.positions]).toEqual([
    -60, 10.25, -58, -60, 10, -58, -58, 10.25, -60, -58, 10, -60,
  ]);
  expect([...face.indices]).toEqual([1, 3, 2, 1, 2, 0]);
  expect(face.along).toEqual(new Float32Array([0, 0, Math.sqrt(8), Math.sqrt(8)]));
});

it("uses zero for a missing lift, preserving the other vertices of the triangle", () => {
  const triangle = {
    ...large,
    positions: new Float32Array([-60, -60, -60, -58, -58, -60]),
    lifts: new Float32Array([0.25, 0.5]),
  };
  const result = drapeMesh(
    triangle,
    field(3, () => 1000),
  );
  expect([...result.positions]).toEqual([-60, 10.25, -60, -60, 10.5, -58, -58, 10, -60]);
  expect([...result.indices]).toEqual([0, 1, 2]);
});

it.each([
  [0.03, 0.03, []],
  [0.03, 0.15, [1, 3, 2]],
  [0.15, 0.03, [1, 2, 0]],
  [0.15, 0.15, [1, 3, 2, 1, 2, 0]],
])("keeps only valid kerb faces from %f to %f m", (start, end, indices) => {
  const face = drapeEdges(
    [
      {
        points: new Float32Array([0, 1, 1, 1]),
        tops: new Float32Array([start, end]),
        bottom: 0.03,
      },
    ],
    field(3, () => 1000),
  );
  expect(Array.from(face.indices)).toEqual(indices);
});

it("cuts a triangle that is a hair wider than a square, where no grid line is left to split at", () => {
  // From one grid point to 5 nm past the next one, over a bump of 1 m at the first point.
  const [step, hair] = [0.1, 5e-9];
  const cells = { width: 4, height: 4, step, xMin: -0.2, zMin: -0.2, heightUnit: 0.01 };
  const bump = parseTerrain(
    cells,
    bytes(Array.from({ length: 16 }, (_, i) => (i === 5 ? 100 : 0))),
  );
  const sliver = {
    ...{ x: 0, z: 0, material: "asphalt" as const, lifts: new Float32Array(3) },
    positions: new Float32Array([-step, -step, -step, hair, hair, hair]),
    indices: new Uint32Array([0, 1, 2]),
  };
  const { positions, indices } = drapeMesh(sliver, bump);
  let area = 0;
  for (let t = 0; t < indices.length; t += 3)
    area += triangleArea(positions, n(indices, t), n(indices, t + 1), n(indices, t + 2));
  expect(Math.abs(area)).toBeCloseTo(step ** 2 / 2, 7);
  for (let v = 0; v < positions.length; v += 3) {
    const ground = terrainTriangleHeight(bump, n(positions, v), n(positions, v + 2));
    expect(n(positions, v + 1)).toBeCloseTo(ground, 5);
  }
});
