// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  Uint8BufferAttribute,
} from "three";
import { describe, expect, it } from "vitest";
import { CHASE_BASE_FOV } from "../../../src/car/camera";
import {
  DETAIL_CELL,
  DETAIL_DISTANCE,
  DETAIL_HYSTERESIS,
  HOUSE_DISTANCE,
  HOUSE_REFRESH,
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

/** The first vertex of each drawn triangle, divided by three: the drawn triangles in order. */
function drawn({ geometry, visible }: Mesh) {
  if (!visible) return [];
  const { start, count } = geometry.drawRange;
  const index = geometry.index;
  if (!index) throw new Error("Missing index");
  const vertices = Array.from({ length: count }, (_, i) => index.getX(start + i));
  const first = vertices.filter((_, i) => i % 3 === 0);
  expect(vertices).toEqual(first.flatMap((vertex) => [vertex, vertex + 1, vertex + 2]));
  return first.map((vertex) => vertex / 3);
}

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
    expect(drawn(plinths)).toEqual([0, 3, 2]);
    lod.update(9 * DETAIL_CELL - DETAIL_DISTANCE, DETAIL_CELL);
    expect(drawn(plinths)).toEqual([1]);
    lod.update(10.5 * DETAIL_CELL, -DETAIL_CELL - DETAIL_DISTANCE);
    expect(drawn(plinths)).toEqual([2]);
    lod.update(10 * DETAIL_CELL, DETAIL_CELL + DETAIL_DISTANCE);
    expect(drawn(plinths)).toEqual([0, 3, 1]);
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

  it("uploads only the changed tail of the index, and nothing while the cells stay", () => {
    const walls = mesh(materials.walls, [flat(1, 1), flat(1, 1), flat(1, 1)]);
    walls.geometry.setAttribute("_wall", new Float32BufferAttribute(perTriangle([-1, 0, 1]), 1));
    const lod = createBuildingLod([walls], materials);
    const index = walls.geometry.index;
    lod.update(eastOf(DETAIL_DISTANCE + 1), 0);
    const version = index?.version;
    lod.update(eastOf(DETAIL_DISTANCE + 2), 0);
    expect(index?.version).toBe(version);
    lod.update(0, 0);
    expect(index?.version).toBe((version ?? 0) + 1);
    expect(index?.updateRanges).toEqual([{ start: 6, count: 3 }]);
    lod.update(1, 0);
    expect(index?.version).toBe((version ?? 0) + 1);
  });

  // REQ-069: with three circles the town is wider than any view.
  it("leaves out the houses that no view reaches, and keeps the order of the others", () => {
    const far = 40 * DETAIL_CELL;
    const walls = mesh(materials.walls, [flat(far, 1), flat(1, 1), flat(far, 1), flat(1, 1)]);
    walls.geometry.setAttribute("_wall", new Float32BufferAttribute(perTriangle([0, 0, 1, -1]), 1));
    const lod = createBuildingLod([walls], materials);
    expect(drawn(walls)).toEqual([0, 1, 2, 3]);
    lod.update(0, 0);
    expect(drawn(walls)).toEqual([1, 3]);
    expect(walls.geometry.index?.updateRanges).toEqual([{ start: 0, count: 6 }]);
    lod.update(far - HOUSE_DISTANCE - DETAIL_CELL - 1, 0);
    expect(drawn(walls)).toEqual([1]);
    lod.update(far - HOUSE_DISTANCE, 0);
    expect(drawn(walls)).toEqual([0, 1, 2]);
    lod.update(far, 0);
    expect(drawn(walls)).toEqual([0, 2]);
    lod.update(far, 10 * far);
    expect(walls.visible).toBe(false);
  });

  it("looks for far houses again only after a stretch of road, or after a jump", () => {
    const roofs = mesh(materials.roofs, [flat(1, 1)]);
    const lod = createBuildingLod([roofs], materials);
    const visibleAt = (distance: number) => {
      lod.update(eastOf(distance), 0);
      return roofs.visible;
    };
    // A whole rewrite of the index takes some milliseconds: 200 m of driving must do without it.
    expect(HOUSE_REFRESH).toBeGreaterThan(200);
    const step = HOUSE_REFRESH / 10;
    expect(visibleAt(HOUSE_DISTANCE)).toBe(true);
    for (let n = 1; n < 10; n++) expect(visibleAt(HOUSE_DISTANCE + n * step)).toBe(true);
    expect(visibleAt(HOUSE_DISTANCE + HOUSE_REFRESH)).toBe(false);
    for (let n = 9; n > 0; n--) expect(visibleAt(HOUSE_DISTANCE + n * step)).toBe(false);
    expect(visibleAt(HOUSE_DISTANCE)).toBe(true);
    expect(visibleAt(HOUSE_DISTANCE + DETAIL_HYSTERESIS + 1)).toBe(false);
  });

  it("keeps every house that a 16:9 view can show", () => {
    // The far plane cuts at 1,400 m of depth (main.ts). At top speed the view opens a bit more;
    // what is missing at its sides then lies behind 95 % of fog.
    const up = Math.tan((CHASE_BASE_FOV * Math.PI) / 360);
    const sideways = 1400 * Math.hypot(1, (up * 16) / 9);
    expect(HOUSE_DISTANCE - HOUSE_REFRESH).toBeGreaterThan(sideways);
  });

  it("keeps every triangle in the vertex buffer, so the near shadows stay as they were", () => {
    const plinths = mesh(materials.plinths, [flat(1, 1), flat(1, 1)]);
    createBuildingLod([plinths], materials).update(5000, 0);
    const [cell] = shadowCells([plinths]);
    expect(cell?.geometry.getAttribute("position").count).toBe(6);
  });
});
