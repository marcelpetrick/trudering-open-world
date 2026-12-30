// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Uint8BufferAttribute,
  type Camera,
} from "three";
import { describe, expect, it } from "vitest";
import {
  DETAIL_CELL,
  DETAIL_DISTANCE,
  DETAIL_HYSTERESIS,
  createBuildingLod,
} from "../../../src/look/buildingLod";
import { shadowCells } from "../../../src/shadows";

type Point = [number, number, number];
type Triangle = [Point, Point, Point];

const materials = {
  walls: new MeshBasicMaterial({ name: "walls" }),
  roofs: new MeshBasicMaterial({ name: "roofs" }),
  plinths: new MeshBasicMaterial({ name: "plinths" }),
};

function mesh(material: MeshBasicMaterial, triangles: Triangle[]) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(triangles.flat(2), 3));
  return new Mesh(geometry, material);
}

function perTriangle(values: number[]) {
  return values.flatMap((value) => [value, value, value]);
}

/** A flat triangle of a few centimetres round (x, z), so its middle is that point. */
function flat(x: number, z: number): Triangle {
  return [
    [x - 0.03, 0, z - 0.03],
    [x, 0, z + 0.06],
    [x + 0.03, 0, z - 0.03],
  ];
}

/** Sees every place of these tests from above. */
const above = new OrthographicCamera(-9000, 9000, 9000, -9000, 0, 2000);
above.position.set(0, 1000, 0);
above.lookAt(0, 0, 0);
above.updateMatrixWorld(true);

/** The triangles that a camera gets, in the order of the drawing. */
function drawn(target: Mesh, camera: Camera = above) {
  if (!target.visible) return [];
  const { index } = target.geometry;
  if (!index) throw new Error("Missing index");
  target.onBeforeRender(
    ...([undefined, undefined, camera] as unknown as Parameters<Mesh["onBeforeRender"]>),
  );
  const batch = target as unknown as {
    _multiDrawStarts: Int32Array;
    _multiDrawCounts: Int32Array;
    _multiDrawCount: number;
  };
  const vertices = Array.from({ length: batch._multiDrawCount }, (_, slot) => {
    const start = (batch._multiDrawStarts[slot] ?? NaN) / 4;
    const count = batch._multiDrawCounts[slot] ?? NaN;
    return Array.from({ length: count }, (_unused, i) => index.getX(start + i));
  }).flat();
  const first = vertices.filter((_, i) => i % 3 === 0);
  expect(vertices).toEqual(first.flatMap((vertex) => [vertex, vertex + 1, vertex + 2]));
  return first.map((vertex) => vertex / 3);
}

const sorted = (values: number[]) => values.toSorted((a, b) => a - b);

/** The x of a camera that far east of the cell at the origin. */
const eastOf = (distance: number) => DETAIL_CELL + distance;

describe("building level of detail (REQ-001)", () => {
  it("keeps the roof planes far away and drops gutters, fascia and soffits", () => {
    const roof = mesh(materials.roofs, [
      flat(1, 1), // 0: roof plane
      flat(1, 1), // 1: accessory (alpha 253), such as a chimney or a gutter
      [
        [0, 5, 0],
        [4, 5, 0],
        [4, 4.88, 0],
      ], // 2: fascia, 12 cm tall
      [
        [0, 5, 0],
        [4, 5, 0],
        [4, 2, 0],
      ], // 3: a vertical roof face stays
      [
        [0, 5, 0],
        [1, 5, 0],
        [0, 5, 1],
      ], // 4: soffit, facing down
      flat(1, 1), // 5: roof plane without an orthophoto sample (alpha 254)
    ]);
    const alpha = perTriangle([255, 253, 255, 255, 255, 254]);
    roof.geometry.setAttribute(
      "color",
      new Uint8BufferAttribute(
        alpha.flatMap((a) => [90, 80, 70, a]),
        4,
        true,
      ),
    );
    const lod = createBuildingLod([roof], materials);
    lod.update(eastOf(DETAIL_DISTANCE + 1), 0);
    expect(drawn(roof)).toEqual([0, 3, 5]);
    lod.update(50, 50);
    expect(drawn(roof)).toEqual([0, 3, 5, 1, 2, 4]);
  });

  it("finds the fascia by any vertical 12 cm edge and keeps other small faces", () => {
    const across: Triangle = [
      [0, 5, 0],
      [4, 5, 0],
      [4, 4.88, 0],
    ];
    const [a, b, c] = across;
    const roof = mesh(materials.roofs, [
      [a, b, c],
      [c, a, b],
      [b, c, a],
      [a, [4, 5, 0.1], [4, 4.88, 0]], // no vertical edge
      [a, b, [4, 4.8, 0]], // 20 cm
    ]);
    createBuildingLod([roof], materials).update(eastOf(DETAIL_DISTANCE + 1), 0);
    expect(drawn(roof)).toEqual([3, 4]);
  });

  it("drops the parapets (wall -1) and keeps every wall", () => {
    const walls = mesh(materials.walls, [flat(1, 1), flat(1, 1), flat(1, 1)]);
    walls.geometry.setAttribute("_wall", new Float32BufferAttribute(perTriangle([0, -1, 7]), 1));
    const legacy = mesh(materials.walls, [flat(1, 1), flat(1, 1)]);
    const lod = createBuildingLod([walls, legacy], materials);
    lod.update(eastOf(DETAIL_DISTANCE + 1), 0);
    expect(drawn(walls)).toEqual([0, 2]);
    expect(drawn(legacy)).toEqual([0, 1]);
    lod.update(0, 0);
    expect(drawn(walls)).toEqual([0, 2, 1]);
  });

  it("hides the plinths and steps where no cell is near, so they cost no draw call", () => {
    const plinths = mesh(materials.plinths, [flat(1, 1), flat(1, 1)]);
    const lod = createBuildingLod([plinths], materials);
    expect(plinths.visible).toBe(true);
    lod.update(eastOf(DETAIL_DISTANCE + 1), 0);
    expect(plinths.visible).toBe(false);
    lod.update(0, 0);
    expect(plinths.visible).toBe(true);
    expect(drawn(plinths)).toEqual([0, 1]);
  });

  it("leaves meshes of other materials alone", () => {
    const other = mesh(new MeshBasicMaterial(), [flat(1, 1)]);
    createBuildingLod([other], materials).update(5000, 0);
    expect(other.geometry.index).toBeNull();
    expect(other.visible).toBe(true);
  });

  it("measures to the nearest edge of each cell, in world space", () => {
    const plinths = mesh(materials.plinths, [flat(1, 1), flat(-1, 1), flat(1, -1), flat(1, 1)]);
    const shell = new Group();
    shell.position.set(10 * DETAIL_CELL, 0, 0);
    shell.add(plinths);
    shell.updateMatrixWorld(true);
    const lod = createBuildingLod([plinths], materials);
    // Cells: [10, 0] holds triangles 0 and 3, [9, 0] holds 1 and [10, -1] holds 2.
    lod.update(11 * DETAIL_CELL + DETAIL_DISTANCE, 0);
    expect(sorted(drawn(plinths))).toEqual([0, 2, 3]);
    lod.update(9 * DETAIL_CELL - DETAIL_DISTANCE, DETAIL_CELL);
    expect(drawn(plinths)).toEqual([1]);
    lod.update(10.5 * DETAIL_CELL, -DETAIL_CELL - DETAIL_DISTANCE);
    expect(drawn(plinths)).toEqual([2]);
    lod.update(10 * DETAIL_CELL, DETAIL_CELL + DETAIL_DISTANCE);
    expect(sorted(drawn(plinths))).toEqual([0, 1, 3]);
  });

  it("switches off later than on, so a house at the limit does not flicker", () => {
    const plinths = mesh(materials.plinths, [flat(1, 1)]);
    const lod = createBuildingLod([plinths], materials);
    const step = DETAIL_HYSTERESIS / 2;
    const visibleAt = (distance: number) => {
      lod.update(eastOf(distance), 0);
      return plinths.visible;
    };
    expect(visibleAt(DETAIL_DISTANCE + step)).toBe(false);
    expect(visibleAt(DETAIL_DISTANCE)).toBe(true);
    expect(visibleAt(DETAIL_DISTANCE + step)).toBe(true);
    expect(visibleAt(DETAIL_DISTANCE + 2 * step)).toBe(true);
    expect(visibleAt(DETAIL_DISTANCE + 2 * step + 1)).toBe(false);
    expect(visibleAt(DETAIL_DISTANCE + step + 1)).toBe(false);
  });

  it("forgets the last view after a jump, so a view never depends on the one before", () => {
    const plinths = mesh(materials.plinths, [flat(1, 1)]);
    const lod = createBuildingLod([plinths], materials);
    lod.update(0, 0);
    expect(plinths.visible).toBe(true);
    lod.update(eastOf(DETAIL_DISTANCE + 1), 0);
    expect(plinths.visible).toBe(false);
  });

  it("REQ-104 shows the small parts around each view", () => {
    const plinths = mesh(materials.plinths, [flat(1, 1), flat(5001, 1)]);
    const lod = createBuildingLod([plinths], materials);
    const other = { position: { x: 5000, z: 0 } };
    lod.update(0, 0);
    expect(drawn(plinths)).toEqual([0]);
    lod.update(0, 0, [other]);
    expect(sorted(drawn(plinths))).toEqual([0, 1]);
    // The first one stands; the other one goes away.
    lod.update(0, 0, [{ position: { x: 2500, z: 0 } }]);
    expect(drawn(plinths)).toEqual([0]);
    lod.update(0, 0, [other]);
    lod.update(0, 0);
    expect(drawn(plinths)).toEqual([0]);
  });

  it("draws only the houses in front of the camera, the nearest first (REQ-073)", () => {
    const walls = mesh(materials.walls, [
      flat(50, -650),
      flat(50, -50),
      flat(50, 850),
      flat(950, 50),
    ]);
    walls.geometry.setAttribute("_wall", new Float32BufferAttribute(perTriangle([0, 0, 0, -1]), 1));
    createBuildingLod([walls], materials).update(50, 50);
    expect(drawn(walls)).toHaveLength(3);
    const camera = new PerspectiveCamera(60, 1, 0.1, 3000);
    camera.position.set(50, 2, 50); // It looks north, along -z.
    camera.updateMatrixWorld(true);
    expect(drawn(walls, camera)).toEqual([1, 0]);
    camera.rotation.y = Math.PI;
    camera.updateMatrixWorld(true);
    expect(drawn(walls, camera)).toEqual([2]);
  });

  it("uploads its index once and never again (REQ-073)", () => {
    const walls = mesh(materials.walls, [flat(1, 1), flat(1, 1), flat(1, 1)]);
    walls.geometry.setAttribute("_wall", new Float32BufferAttribute(perTriangle([-1, 0, 1]), 1));
    const lod = createBuildingLod([walls], materials);
    for (const x of [5000, 0, 5000]) {
      lod.update(x, 0);
      expect(drawn(walls)).toEqual(x ? [1, 2] : [1, 2, 0]);
    }
    expect(walls.geometry.index?.version).toBe(0);
  });

  it("leaves out the houses beyond the far plane, without a new index (REQ-069)", () => {
    const walls = mesh(materials.walls, [flat(50, -1350), flat(50, -1550), flat(50, 50)]);
    const lod = createBuildingLod([walls], materials);
    const camera = new PerspectiveCamera(60, 1, 0.1, 1400);
    camera.position.set(50, 2, 90);
    camera.updateMatrixWorld(true);
    lod.update(50, 90);
    expect(drawn(walls, camera)).toEqual([2]);
    camera.position.z = 0;
    camera.updateMatrixWorld(true);
    lod.update(50, 0);
    expect(drawn(walls, camera)).toEqual([0]);
    expect(walls.geometry.index?.version).toBe(0);
  });

  it("keeps every triangle in the vertex buffer, so the near shadows stay as they were", () => {
    const plinths = mesh(materials.plinths, [flat(1, 1), flat(1, 1)]);
    createBuildingLod([plinths], materials).update(5000, 0);
    const [cell] = shadowCells([plinths]);
    expect(cell?.geometry.getAttribute("position").count).toBe(6);
  });
});
