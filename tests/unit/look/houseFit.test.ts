// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059, A-60: houses fit the drawn ground and each other.
import { Mesh, PlaneGeometry } from "three";
import { describe, expect, it } from "vitest";
import {
  doorLift,
  isolateShafts,
  nestedBuildings,
  readFootprints,
  sinkPlinth,
  withoutBuildings,
} from "../../../src/look/houseFit";
import type { HouseStyles } from "../../../src/look/houseStyle";
import { box, walls } from "./houseBoxes";

describe("footprints", () => {
  it("reads area, extent and height of each building from its walls, over several parts", () => {
    const footprints = readFootprints([
      walls(box(7, 10, 20, 4, 3, 6), box(8, 0, 0, 1, 1, 9)),
      walls(box(9, -5, -5, 2, 2, 3)),
    ]);
    expect([...footprints.keys()]).toEqual([7, 8, 9]);
    expect(footprints.get(7)).toMatchObject({
      area: 12,
      top: 11,
      height: 6,
      minX: 10,
      minZ: 20,
      maxX: 14,
      maxZ: 23,
    });
    expect(footprints.get(8)?.area).toBe(1);
    expect(footprints.get(9)?.edges).toHaveLength(4);
  });

  it("leaves out parapets and walls that start above the ground floor", () => {
    const mesh = walls(box(7, 0, 0, 4, 3, 6));
    const wall = mesh.geometry.getAttribute("_wall");
    for (let i = 0; i < 4; i++) wall.setX(i, -1);
    const uv = mesh.geometry.getAttribute("uv");
    for (let i = 4; i < 8; i++) uv.setY(i, uv.getY(i) + 3);
    expect(readFootprints([mesh]).get(7)?.edges).toHaveLength(2);
  });

  it("has nothing for data without building numbers, wall numbers or coordinates", () => {
    for (const name of ["uv", "_building", "_wall"]) {
      const mesh = walls(box(7, 0, 0, 4, 3, 6));
      mesh.geometry.deleteAttribute(name);
      expect(readFootprints([mesh]).size).toBe(0);
    }
  });
});

describe("nested buildings", () => {
  const nested = (...boxes: ReturnType<typeof box>[]) => [
    ...nestedBuildings(readFootprints([walls(...boxes)])),
  ];
  it("finds a building whose outline and roof lie inside a bigger one", () => {
    expect(nested(box(1, 0, 0, 20, 20, 12), box(2, 0, 5, 6, 6, 9))).toEqual([2]);
    expect(nested(box(2, 0, 5, 6, 6, 9), box(1, 0, 0, 20, 20, 12))).toEqual([2]);
  });

  it("keeps a tower that rises above the bigger one, a neighbour and one that sticks out", () => {
    expect(nested(box(1, 0, 0, 20, 20, 12), box(2, 5, 5, 6, 6, 15))).toEqual([]);
    expect(nested(box(1, 0, 0, 20, 20, 12), box(2, 20, 5, 6, 6, 9))).toEqual([]);
    expect(nested(box(1, 0, 0, 20, 20, 12), box(2, 16, 5, 6, 6, 9))).toEqual([]);
    expect(nested(box(1, 0, 0, 20, 20, 12), box(2, 0, 0, 20, 20, 12))).toEqual([]);
  });

  it("keeps a house in the open corner of an L-shaped one", () => {
    // Two wings with one number: the box around them holds the small house, the outline does not.
    const corner = [box(1, 0, 0, 20, 4, 12), box(1, 0, 4, 4, 16, 12)];
    expect(nested(...corner, box(2, 10, 10, 5, 5, 6))).toEqual([]);
  });

  it("takes the triangles of a building out of the index and keeps the others", () => {
    const { geometry } = walls(box(1, 0, 0, 20, 20, 12), box(2, 0, 5, 6, 6, 9));
    withoutBuildings(geometry, new Set([2]));
    expect(geometry.getIndex()?.count).toBe(24);
    expect(Math.max(...(geometry.getIndex()?.array ?? []))).toBe(15);
    withoutBuildings(geometry, new Set());
    expect(geometry.getIndex()?.count).toBe(24);
  });

  it("changes nothing in a part without the building, without numbers or without an index", () => {
    const { geometry } = walls(box(1, 0, 0, 20, 20, 12));
    const index = geometry.getIndex();
    withoutBuildings(geometry, new Set([2]));
    expect(geometry.getIndex()).toBe(index);
    geometry.setIndex(null);
    withoutBuildings(geometry, new Set([1]));
    expect(geometry.getIndex()).toBeNull();
    geometry.setIndex(index);
    geometry.deleteAttribute("_building");
    withoutBuildings(geometry, new Set([1]));
    expect(geometry.getIndex()).toBe(index);
  });
});

describe("shafts", () => {
  const styles: HouseStyles = {
    "1": ["plaster", "#eeeeee", "roof_tiles", 2, 1, false, [0, 1, 1, 2.1]],
    "2": ["brick", "#aa5533", "slate", 3, 2, false, [0, 0.5, 1, 2.1]],
    "3": ["wood", "#775533", "metal", 0, 0, true, [0, 1, 1, 2.1]],
  };
  const fit = (...boxes: ReturnType<typeof box>[]) =>
    isolateShafts(readFootprints([walls(...boxes)]), styles);

  it("gives a high building below 3 m² the walls of the house it touches, and no windows or door", () => {
    const fitted = fit(box(1, 0, 0, 10, 10, 6), box(2, 10, 4, 1, 1, 9), box(3, 20, 0, 3, 3, 3));
    expect(fitted["2"]).toEqual(["plaster", "#eeeeee", "roof_tiles", 0, 0, false, null]);
    expect(fitted["1"]).toBe(styles["1"]);
    expect(fitted["3"]).toBe(styles["3"]);
  });

  it("takes the biggest of several houses it touches", () => {
    const fitted = fit(box(3, 11, 0, 4, 4, 3), box(1, 0, 0, 10, 10, 6), box(2, 10, 1, 1, 1, 9));
    expect(fitted["2"]?.[1]).toBe("#eeeeee");
  });

  it("prefers the house it touches with more corners to a bigger one", () => {
    // The shaft leans on the small house with two corners and meets the big one with one.
    const small = box(3, 11, 0, 4, 4, 3);
    const big = box(1, 0, -10, 10, 10, 6);
    const shaft = box(2, 10, 0, 1, 1, 9);
    expect(fit(big, small, shaft)["2"]?.slice(0, 3)).toEqual(["wood", "#775533", "metal"]);
    expect(fit(small, big, shaft)["2"]?.slice(0, 3)).toEqual(["wood", "#775533", "metal"]);
  });

  it("keeps the own walls of a shaft that stands alone", () => {
    expect(fit(box(1, 0, 0, 10, 10, 6), box(2, 30, 4, 1, 1, 9))["2"]).toEqual([
      "brick",
      "#aa5533",
      "slate",
      0,
      0,
      false,
      null,
    ]);
  });

  it("changes neither a low shed nor a building from 3 m² nor one without a style", () => {
    expect(fit(box(2, 0, 0, 1, 1, 3.4))["2"]).toBe(styles["2"]);
    expect(fit(box(2, 0, 0, 1.5, 2, 9))["2"]).toBe(styles["2"]);
    expect(Object.keys(fit(box(9, 0, 0, 1, 1, 9)))).toEqual(["1", "2", "3"]);
  });
});

describe("plinths on a slope", () => {
  // An upright band of 6 m along x between y 4.7 and 5.4, as the pipeline builds it.
  const band = () => new Mesh(new PlaneGeometry(6, 0.7).translate(3, 5.05, 0));
  const heights = (mesh: Mesh) => {
    const position = mesh.geometry.getAttribute("position");
    return [0, 1, 2, 3].map((i) => +position.getY(i).toFixed(3));
  };

  it("pulls the lower edge below the lowest ground along it and keeps the upper edge", () => {
    const mesh = band();
    // A dip of 1 m in the middle of the edge.
    sinkPlinth(mesh, (x) => (x > 2 && x < 4 ? 4 : 5));
    expect(heights(mesh)).toEqual([5.4, 5.4, 3.95, 3.95]);
  });

  it("changes nothing where the band already reaches the ground", () => {
    const mesh = band();
    sinkPlinth(mesh, () => 4.9);
    expect(heights(mesh)).toEqual([5.4, 5.4, 4.7, 4.7]);
  });

  it("works in world space and leaves level faces alone", () => {
    const mesh = band();
    mesh.position.set(100, 10, 0);
    mesh.updateMatrixWorld();
    sinkPlinth(mesh, (x) => (x >= 100 ? 14 : 0));
    expect(heights(mesh)).toEqual([5.4, 5.4, 3.95, 3.95]);
    const level = new Mesh(new PlaneGeometry(6, 1).rotateX(-Math.PI / 2).translate(0, 5, 0));
    sinkPlinth(level, () => 0);
    expect(heights(level)).toEqual([5, 5, 5, 5]);
  });
});

describe("doorLift", () => {
  const door = { sill: 0.4, height: 2.1 };
  it("lifts a door out of the ground and leaves 30 cm of ground above the base alone", () => {
    expect(doorLift(0.3, 6, door)).toBe(0);
    expect(doorLift(-1, 6, door)).toBe(0);
    expect(doorLift(1.5, 6, door)).toBeCloseTo(1.2, 9);
  });

  it("stops below the eave", () => {
    // 3.2 m of wall leave 0.62 m above the door and its casing.
    expect(doorLift(1.2, 3.2, door)).toBeCloseTo(0.62, 9);
    expect(doorLift(0.6, 2, door)).toBe(0);
  });

  it("gives up a door that would stay more than half in the ground", () => {
    expect(doorLift(2.2, 3.2, door)).toBeUndefined();
    expect(doorLift(2, 3.2, door)).toBeCloseTo(0.62, 9);
  });
});
