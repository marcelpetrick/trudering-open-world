// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: what the wall mesh, the tag and the signs say of a house.
import { BufferGeometry, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { readDoors, type HouseDoor } from "../../../src/inside/doors";
import {
  areaOf,
  type FacadeWall,
  kindOf,
  placeAt,
  readFacts,
  readWalls,
  roomSpace,
  toHouse,
  toWorld,
  wallWindows,
} from "../../../src/inside/facts";
import type { Place, PlaceKind } from "../../../src/missions/places";
import { houseMesh, type HouseShape } from "./fixtures";

const place = (kind: PlaceKind, x: number, z: number, name: string = kind): Place => ({
  ...{ id: `node/${name}`, kind, name, x, z },
  sign: { x, z, heading: 0 },
  visit: { x, z: z + 3 },
});
const facts = (
  shape: Partial<HouseShape> = {},
  more: Partial<Parameters<typeof readFacts>[0]> = {},
) => {
  const mesh = houseMesh({ door: [0, 4, 1, 2.1], ...shape });
  const [door] = readDoors(mesh) as [HouseDoor];
  return readFacts({
    ...{ mesh, door, tagOf: () => "yes", places: [], inHouse: () => false },
    ...more,
  });
};
const wall = (over: Partial<FacadeWall> = {}): FacadeWall => ({
  ...{ ax: 0, az: 0, bx: 10, bz: 0, bay: 2.5, storeys: 2, seed: 3, height: 6.5 },
  ...{ concrete: false, french: false, shutters: false },
  ...over,
});

describe("the facts of a house (REQ-065)", () => {
  it("are its size, storeys, kind and windows in the frame of the door", () => {
    const found = facts();
    expect(found).toMatchObject({ kind: "home", seed: 7, storeys: 2, place: undefined });
    // A person who walks in has the longer part of the front wall on the right (-x).
    expect(found.low).toBeCloseTo(-6, 4);
    expect(found.high).toBeCloseTo(4, 4);
    expect(found.depth).toBeCloseTo(8, 4);
    expect(new Set(found.windows.map(({ side }) => side))).toEqual(
      new Set(["front", "back", "low", "high"]),
    );
    for (const { side, at, storey } of found.windows) {
      expect(storey === 0 || storey === 1).toBe(true);
      const [from, to] = side === "front" || side === "back" ? [-6, 4] : [0, 8];
      expect(at).toBeGreaterThan(from);
      expect(at).toBeLessThan(to);
    }
  });

  it("are the same for each visit", () => {
    expect(facts()).toEqual(facts());
  });

  it("know no window that looks into the house of a neighbour", () => {
    // The neighbour stands on the side of x > 10.
    const sides = facts({}, { inHouse: (x) => x > 10.1 }).windows.map(({ side }) => side);
    expect(sides).not.toContain("low");
    expect(sides).toContain("high");
  });

  it("take the shop whose sign hangs on the house", () => {
    const bakery = place("bakery", 6, 0.1);
    expect(facts({}, { places: [place("pharmacy", 60, 0), bakery] })).toMatchObject({
      ...{ kind: "shop", goods: "bakery", place: bakery },
    });
  });

  it("find no walls in a mesh without the look, and skip the parapets", () => {
    expect(readWalls(new Mesh(new BufferGeometry()), 7)).toEqual([]);
    const mesh = houseMesh({ door: null });
    const walls = readWalls(mesh, 7);
    expect(walls).toHaveLength(4);
    expect(areaOf(walls)).toBeCloseTo(80, 3);
    expect(readWalls(mesh, 8)).toEqual([]);
    const { _wall } = mesh.geometry.attributes;
    for (let i = 0; i < 6; i++) _wall?.setX(i, -1);
    expect(readWalls(mesh, 7)).toHaveLength(3);
  });
});

describe("the kind of a house", () => {
  const kind = (over: Partial<Parameters<typeof kindOf>[0]> = {}) =>
    kindOf({ tag: "yes", place: undefined, garage: false, storeys: 2, area: 100, ...over });

  it("comes from the sign first", () => {
    const goods = (one: PlaceKind) => kind({ place: place(one, 0, 0), tag: "garage" });
    expect(goods("bakery")).toEqual({ kind: "shop", goods: "bakery" });
    expect(goods("supermarket")).toEqual({ kind: "shop", goods: "supermarket" });
    expect(goods("pharmacy")).toEqual({ kind: "shop", goods: "pharmacy" });
    expect(goods("car_repair")).toEqual({ kind: "shop", goods: "workshop" });
    expect(goods("school")).toEqual({ kind: "school", goods: undefined });
  });

  it("comes from the tag next", () => {
    const tags = ["church", "school", "retail", "office", "apartments", "garage"];
    expect(tags.map((tag) => kind({ tag }).kind)).toEqual([
      ...["church", "school", "shop", "office", "flats", "shed"],
    ]);
    expect(kind({ tag: "retail" }).goods).toBe("supermarket");
    // A church of the size of a chapel at the way is one small room.
    expect(kind({ tag: "church", area: 12, storeys: 1 }).kind).toBe("shed");
  });

  it("comes from the size when the tag says nothing", () => {
    expect(kind().kind).toBe("home");
    expect(kind({ tag: undefined, garage: true }).kind).toBe("shed");
    expect(kind({ area: 20, storeys: 1 }).kind).toBe("shed");
    expect(kind({ area: 30, storeys: 2 }).kind).toBe("home");
    expect(kind({ storeys: 0 }).kind).toBe("shed");
    expect(kind({ storeys: 3, area: 200 }).kind).toBe("flats");
    expect(kind({ storeys: 5 }).kind).toBe("flats");
    expect(kind({ area: 500 }).kind).toBe("flats");
  });
});

describe("the sign at a house", () => {
  it("belongs to the house it hangs on; the nearest to the door wins", () => {
    const [far, near] = [place("bakery", 9, 0.2, "far"), place("pharmacy", 2, 0.2, "near")];
    expect(placeAt([wall()], [far, near], { x: 1, z: 0 })).toBe(near);
    expect(placeAt([wall()], [place("bakery", 5, 2)], { x: 1, z: 0 })).toBeUndefined();
  });
});

describe("the frame of the house", () => {
  it("has the door at its origin and leads in along +z", () => {
    const door = { x: 5, z: -3, heading: 1.1 };
    expect(toHouse(door, 5 + Math.sin(1.1), -3 + Math.cos(1.1)).z).toBeCloseTo(1, 9);
    const { x, z } = toWorld(door, 2, 7);
    expect(toHouse(door, x, z).x).toBeCloseTo(2, 9);
    expect(toHouse(door, x, z).z).toBeCloseTo(7, 9);
  });
});

describe("the space behind the front wall", () => {
  const ring = (...points: [number, number][]) =>
    points.map(([ax, az], i) => {
      const [bx, bz] = points[(i + 1) % points.length] as [number, number];
      return wall({ ax, az, bx, bz });
    });

  it("is the biggest rectangle with the door in its front", () => {
    // An L: 10 m wide and 4 m deep, and 9 m deep in its left part.
    const walls = ring([-4, 0], [6, 0], [6, 4], [1, 4], [1, 9], [-4, 9]);
    expect(roomSpace(walls, 1)).toEqual({ low: -4, high: 1, depth: 9 });
    expect(roomSpace(ring([-4, 0], [6, 0], [6, 8], [-4, 8]), 1)).toEqual({
      ...{ low: -4, high: 6, depth: 8 },
    });
  });

  it("ends in a very big hall", () => {
    const { low, high, depth } = roomSpace(ring([-90, 0], [90, 0], [90, 90], [-90, 90]), 1);
    expect([low, high, depth]).toEqual([-26, 26, 26]);
  });
});

describe("the windows of a wall", () => {
  it("stand in the middle of each bay of each storey", () => {
    const windows = wallWindows(wall());
    expect(windows).toHaveLength(8);
    expect(windows.map(({ along }) => along).slice(0, 4)).toEqual([1.25, 3.75, 6.25, 8.75]);
    expect(windows.at(-1)?.storey).toBe(1);
  });

  it("are none in a narrow bay, and only where the wall is high enough", () => {
    expect(wallWindows(wall({ bay: 1.3 }))).toEqual([]);
    expect(wallWindows(wall({ height: 3.2 }))).toHaveLength(4);
  });

  it("are wide in a school and narrow beside shutters", () => {
    const half = (over: Partial<FacadeWall>) => wallWindows(wall(over))[0]?.half ?? 0;
    expect(half({ concrete: true })).toBeGreaterThan(1);
    expect(half({ shutters: true })).toBeLessThanOrEqual(0.575);
  });
});
