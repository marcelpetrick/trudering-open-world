// SPDX-License-Identifier: GPL-3.0-or-later
import { BufferGeometry, Color, Float32BufferAttribute, Mesh, PlaneGeometry } from "three";
import { describe, expect, it } from "vitest";
import { facadeColor } from "../../../src/look/facade";
import { prepareFacadeGeometry, PUBLIC_MARK } from "../../../src/look/facadeGeometry";
import { buildingSeed } from "../../../src/look/houseRules";
import { BALCONIES, PUBLIC_USE, SHUTTERS, type HouseStyles } from "../../../src/look/houseStyle";

function wall(height: number) {
  const mesh = new Mesh(new PlaneGeometry(6, height).translate(3, height / 2, 0));
  mesh.position.set(1, 0, 0);
  mesh.updateMatrixWorld();
  return mesh;
}

it("keeps authored UVs and storeys when a pitched roof rises above a short wall", () => {
  const mesh = wall(3.25);
  mesh.geometry.setAttribute("uv", new Float32BufferAttribute([2, 4, 7, 4, 2, 0.75, 7, 0.75], 2));
  mesh.geometry.setAttribute("_building", new Float32BufferAttribute([7, 7, 7, 7], 1));
  mesh.geometry.setAttribute("_storeys", new Float32BufferAttribute([1, 1, 1, 1], 1));
  prepareFacadeGeometry(mesh);
  expect([...mesh.geometry.getAttribute("lookFacadeLayout").array]).toEqual([
    0, 4, 2.5, 1, 5, 4, 2.5, 1, 0, 0.75, 2.5, 1, 5, 0.75, 2.5, 1,
  ]);
  const color = new Color(facadeColor(7, 0));
  expect([...mesh.geometry.getAttribute("lookFacadeColor").array.slice(0, 3)]).toEqual([
    Math.fround(color.r),
    Math.fround(color.g),
    Math.fround(color.b),
  ]);
});

it("uses the same plaster colour for one building across glTF primitives", () => {
  function colorAt(x: number, building: number) {
    const mesh = wall(6);
    mesh.position.x = x;
    mesh.updateMatrixWorld();
    mesh.geometry.setAttribute("_building", new Float32BufferAttribute(Array(4).fill(building), 1));
    mesh.geometry.setAttribute("_storeys", new Float32BufferAttribute([0, 0, 0, 0], 1));
    prepareFacadeGeometry(mesh);
    expect(mesh.geometry.getAttribute("lookFacadeLayout").getW(0)).toBe(0);
    return [...mesh.geometry.getAttribute("lookFacadeColor").array.slice(0, 3)];
  }
  expect(colorAt(1, 1)).toEqual(colorAt(2, 1));
  expect(colorAt(1, 2)).toEqual(new Color(facadeColor(2, 0)).toArray().map(Math.fround));
  expect(colorAt(1, 1)).not.toEqual(colorAt(1, 2));
});

it("projects legacy position onto the wall in metres and counts two storeys", () => {
  const mesh = wall(6);
  mesh.geometry.deleteAttribute("uv");
  prepareFacadeGeometry(mesh);
  expect([...mesh.geometry.getAttribute("lookFacadeLayout").array]).toEqual([
    0, 6, 3, 2, 6, 6, 3, 2, 0, 0, 3, 2, 6, 0, 3, 2,
  ]);
});

it("uses the authored storey count on a tall format 2 wall", () => {
  const mesh = wall(6);
  mesh.geometry.setAttribute("uv", new Float32BufferAttribute([1, 7, 8, 7, 1, 1, 8, 1], 2));
  mesh.geometry.setAttribute("_building", new Float32BufferAttribute([7, 7, 7, 7], 1));
  mesh.geometry.setAttribute("_storeys", new Float32BufferAttribute([1, 1, 1, 1], 1));
  prepareFacadeGeometry(mesh);
  expect([...mesh.geometry.getAttribute("lookFacadeLayout").array]).toEqual([
    0, 7, 3.5, 1, 7, 7, 3.5, 1, 0, 1, 3.5, 1, 7, 1, 3.5, 1,
  ]);
});

it.each([
  { grouping: "legacy walls", shortBuilding: undefined, shortStoreys: 0 },
  { grouping: "different building IDs", shortBuilding: 8, shortStoreys: 0 },
  { grouping: "the same building ID", shortBuilding: 7, shortStoreys: 2 },
])(
  "sets the cutoff for corner-touching walls with $grouping",
  ({ shortBuilding, shortStoreys }) => {
    const mesh = wall(6);
    mesh.geometry.deleteAttribute("uv");
    mesh.geometry.setAttribute(
      "position",
      new Float32BufferAttribute(
        [0, 6, 0, 6, 6, 0, 0, 0, 0, 6, 0, 0, 6, 3.25, 0, 6, 3.25, 6, 6, 0, 0, 6, 0, 6],
        3,
      ),
    );
    mesh.geometry.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
    if (shortBuilding !== undefined) {
      mesh.geometry.setAttribute(
        "_building",
        new Float32BufferAttribute(
          [7, 7, 7, 7, shortBuilding, shortBuilding, shortBuilding, shortBuilding],
          1,
        ),
      );
    }
    prepareFacadeGeometry(mesh);
    const layout = mesh.geometry.getAttribute("lookFacadeLayout");
    expect([layout.getW(0), layout.getW(1), layout.getW(2), layout.getW(3)]).toEqual([2, 2, 2, 2]);
    expect([layout.getW(4), layout.getW(5), layout.getW(6), layout.getW(7)]).toEqual([
      shortStoreys,
      shortStoreys,
      shortStoreys,
      shortStoreys,
    ]);
  },
);

it("starts the legacy window grid at the base of a raised wall", () => {
  const mesh = wall(6);
  mesh.geometry.deleteAttribute("uv");
  mesh.geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      [0, 6, 0, 6, 6, 0, 0, 0, 0, 6, 0, 0, 6, 12, 0, 6, 12, 6, 6, 6, 0, 6, 6, 6],
      3,
    ),
  );
  mesh.geometry.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
  prepareFacadeGeometry(mesh);
  expect([...mesh.geometry.getAttribute("lookFacadeLayout").array.slice(16)]).toEqual([
    0, 6, 3, 2, 6, 6, 3, 2, 0, 0, 3, 2, 6, 0, 3, 2,
  ]);
});

it("assigns one colour to connected legacy walls and a separate colour to a disconnected shell", () => {
  const mesh = wall(6);
  mesh.geometry.deleteAttribute("uv");
  mesh.geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      [
        0, 6, 0, 5, 6, 0, 0, 0, 0, 5, 0, 0, 5, 6, 0, 5, 6, 6, 5, 0, 0, 5, 0, 6, 0, 6, 11, 6, 6, 11,
        0, 0, 11, 6, 0, 11,
      ],
      3,
    ),
  );
  mesh.geometry.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5, 8, 10, 9, 10, 11, 9]);
  prepareFacadeGeometry(mesh);
  const colors = mesh.geometry.getAttribute("lookFacadeColor").array;
  const first = new Color(facadeColor(1, 0)).toArray().map(Math.fround);
  const second = new Color(facadeColor(1, 11)).toArray().map(Math.fround);
  expect(facadeColor(1, 0)).not.toBe(facadeColor(6, 0));
  expect(first).not.toEqual(second);
  expect([...colors]).toEqual([
    ...first,
    ...first,
    ...first,
    ...first,
    ...first,
    ...first,
    ...first,
    ...first,
    ...second,
    ...second,
    ...second,
    ...second,
  ]);
});

it("rejects a wall whose original index was removed", () => {
  const mesh = wall(6);
  mesh.geometry.setIndex(null);
  expect(() => prepareFacadeGeometry(mesh)).toThrow(
    "Prepare facade coordinates before removing wall indices.",
  );
});

it("packs the authored material, street door and shutters consistently across the wall", () => {
  const mesh = wall(6);
  mesh.geometry.setAttribute("_building", new Float32BufferAttribute([7, 7, 7, 7], 1));
  mesh.geometry.setAttribute("_wall", new Float32BufferAttribute([2, 2, 2, 2], 1));
  prepareFacadeGeometry(mesh, {
    "7": ["brick", "#12ab34", "roof_tiles", 2, 1, false, [2, 1.5, 1, 2.1]],
  });
  const door = mesh.geometry.getAttribute("lookDoor");
  expect([...door.array]).toEqual(
    Array.from({ length: 4 }, () => [1.5, 1, Math.fround(2.1), 0]).flat(),
  );
  const style = mesh.geometry.getAttribute("lookWallStyle");
  // Brick, shutters, no balcony, and the number of the building for its small differences.
  const seed = buildingSeed(7);
  expect(seed).toBeGreaterThan(0);
  expect([...style.array]).toEqual(Array.from({ length: 4 }, () => [1, 1, 0, seed]).flat());
  expect([...mesh.geometry.getAttribute("lookFacadeColor").array.slice(0, 3)]).toEqual(
    new Color("#12ab34").toArray().map(Math.fround),
  );
  expect(mesh.geometry.getAttribute("lookFacadeLayout").getW(0)).toBe(2);

  mesh.geometry.setAttribute("_wall", new Float32BufferAttribute([3, 3, 3, 3], 1));
  prepareFacadeGeometry(mesh, {
    "7": ["brick", "#12ab34", "roof_tiles", 2, 1, false, [2, 1.5, 1, 2.1]],
  });
  // No door: its width, height and lift are 0. The first value is the place of a downpipe.
  expect([...mesh.geometry.getAttribute("lookDoor").array].filter((_, i) => i % 4)).toEqual(
    Array(12).fill(0),
  );
});

it.each([
  { details: 0, shutters: 0, balcony: 0 },
  { details: 1, shutters: 1, balcony: 0 },
  { details: 2, shutters: 0, balcony: 1 },
])(
  "keeps shutters and balconies in values of their own, so rounding cannot mix them ($details)",
  ({ details, shutters, balcony }) => {
    const mesh = wall(6);
    mesh.geometry.setAttribute("_building", new Float32BufferAttribute([7, 7, 7, 7], 1));
    prepareFacadeGeometry(mesh, {
      "7": ["clinker", "#12ab34", "roof_tiles", 2, details, false, null],
    });
    const style = mesh.geometry.getAttribute("lookWallStyle");
    expect([style.getX(3), style.getY(3), style.getZ(3)]).toEqual([2, shutters, balcony]);
  },
);

it("REQ-075 marks a public building beside its storeys, and keeps all other numbers", () => {
  const numbers = (details: number) => {
    const mesh = wall(6);
    mesh.geometry.setAttribute("_building", new Float32BufferAttribute([7, 7, 7, 7], 1));
    prepareFacadeGeometry(mesh, {
      "7": ["plaster", "#12ab34", "roof_tiles", 2, details, false, null],
    });
    const [layout, style] = ["lookFacadeLayout", "lookWallStyle"].map((name) => [
      ...mesh.geometry.getAttribute(name).array.slice(0, 4),
    ]) as [number[], number[]];
    return { layout: layout.slice(0, 3), storeys: layout[3] ?? NaN, style };
  };
  for (const details of [0, SHUTTERS, BALCONIES]) {
    const [home, school] = [numbers(details), numbers(details + PUBLIC_USE)];
    expect(home.storeys).toBe(2);
    expect(school.storeys).toBe(2 + PUBLIC_MARK);
    // Whoever wants the storeys rounds them, as the shader and the walk-in houses do.
    expect(Math.round(school.storeys)).toBe(2);
    expect([school.layout, school.style]).toEqual([home.layout, home.style]);
  }
});

it("gives a building without an appearance row plain plaster and its own number", () => {
  const mesh = wall(6);
  mesh.geometry.setAttribute("_building", new Float32BufferAttribute([9, 9, 9, 9], 1));
  prepareFacadeGeometry(mesh);
  const style = mesh.geometry.getAttribute("lookWallStyle");
  expect([...style.array.slice(0, 4)]).toEqual([0, 0, 0, buildingSeed(9)]);
});

it("places a raised doorstep in front of the chosen wall and leaves garage thresholds flat", () => {
  const mesh = wall(6);
  mesh.geometry.deleteAttribute("uv");
  mesh.geometry.setAttribute("_building", new Float32BufferAttribute([7, 7, 7, 7], 1));
  mesh.geometry.setAttribute("_wall", new Float32BufferAttribute([2, 2, 2, 2], 1));
  const points: number[] = [];
  prepareFacadeGeometry(
    mesh,
    {
      "7": ["brick", "#12ab34", "roof_tiles", 2, 1, false, [2, 2, 1, 2.1]],
    },
    points,
  );
  // Eight triangles: the top, the front and two for each side, down to the wall.
  expect(points).toHaveLength(72);
  const corners = Array.from({ length: 24 }, (_, i) => points.slice(3 * i, 3 * i + 3).join());
  for (const x of [2.35, 3.65]) {
    const side = corners.filter((corner) => corner.startsWith(`${x},`));
    expect(new Set(side)).toEqual(
      new Set([`${x},0,0`, `${x},0,0.43`, `${x},0.4,0`, `${x},0.4,0.43`]),
    );
  }
  expect([...new Set(points.filter((_, i) => i % 3 === 0))].sort()).toEqual([2.35, 3.65]);
  expect([...new Set(points.filter((_, i) => i % 3 === 1))].sort()).toEqual([0, 0.4]);
  expect([...new Set(points.filter((_, i) => i % 3 === 2))].sort()).toEqual([0, 0.43]);
  points.length = 0;
  prepareFacadeGeometry(
    mesh,
    {
      "7": ["brick", "#12ab34", "roof_tiles", 0, 0, true, [2, 2, 2.5, 2.1]],
    },
    points,
  );
  expect(points).toEqual([]);
  expect(mesh.geometry.getAttribute("lookDoor").getZ(0)).toBeCloseTo(-2.1);
  expect(mesh.geometry.getAttribute("lookFacadeLayout").getW(0)).toBe(0);
});

it("REQ-073 keeps a doorstep along the wall when its first triangle is a splinter", () => {
  // The world file rounds places to 2 mm, so a triangle 1 cm wide can turn by many degrees.
  const mesh = new Mesh(new BufferGeometry());
  mesh.geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 0, 0, 0.01, 0, 0.002, 6, 0, 0, 6, 6, 0, 0, 6, 0], 3),
  );
  mesh.geometry.setAttribute("_building", new Float32BufferAttribute([7, 7, 7, 7, 7], 1));
  mesh.geometry.setAttribute("_wall", new Float32BufferAttribute([2, 2, 2, 2, 2], 1));
  mesh.geometry.setAttribute(
    "uv",
    new Float32BufferAttribute([0, 0, 0.01, 0, 6, 0, 6, 6, 0, 6], 2),
  );
  mesh.geometry.setIndex([0, 1, 4, 1, 2, 3, 1, 3, 4]);
  const steps: number[] = [];
  prepareFacadeGeometry(
    mesh,
    { "7": ["brick", "#12ab34", "roof_tiles", 2, 1, false, [2, 5, 1, 2.1]] },
    steps,
  );
  const across = steps.filter((_, i) => i % 3 === 2);
  expect(Math.min(...across)).toBeCloseTo(0, 2);
  expect(Math.max(...across)).toBeCloseTo(0.43, 2);
});

describe("REQ-033 a door on a slope (A-60)", () => {
  const style = (garage = false): HouseStyles => ({
    "7": ["brick", "#12ab34", "roof_tiles", 2, 1, garage, [2, 2, 1, 2.1]],
  });
  function fitted(ground: (x: number, z: number) => number, garage = false) {
    const mesh = wall(6);
    mesh.geometry.deleteAttribute("uv");
    mesh.geometry.setAttribute("_building", new Float32BufferAttribute([7, 7, 7, 7], 1));
    mesh.geometry.setAttribute("_wall", new Float32BufferAttribute([2, 2, 2, 2], 1));
    const steps: number[] = [];
    prepareFacadeGeometry(mesh, style(garage), steps, ground);
    const heights = steps.filter((_, i) => i % 3 === 1);
    return {
      door: [...mesh.geometry.getAttribute("lookDoor").array.slice(0, 4)],
      steps: [...new Set(heights.map((y) => +y.toFixed(6)))].sort((a, b) => a - b),
    };
  }

  it("lifts the door and its step to the ground half a metre in front of it", () => {
    // The wall starts at x 1, so the door stands at x 3; it opens towards +z.
    const { door, steps } = fitted((x, z) => (x === 3 && z === 0.5 ? 1.3 : 1.2));
    expect(door).toEqual([2, 1, Math.fround(2.1), 1]);
    expect(steps).toEqual([1, 1.4]);
  });

  it("leaves the door on level ground and draws the step down to lower ground", () => {
    expect(fitted(() => 0.1)).toEqual({ door: [2, 1, Math.fround(2.1), 0], steps: [0, 0.4] });
    expect(fitted(() => -0.8).steps).toEqual([-0.9, 0.4]);
    // The lowest front corner counts: it lies 0.65 m beside the middle of the door.
    expect(fitted((x) => (x > 3.6 ? -0.5 : 0)).steps).toEqual([-0.6, 0.4]);
    expect(fitted((x) => (x < 2.4 ? -0.5 : 0)).steps).toEqual([-0.6, 0.4]);
    // So does the ground at the wall, where the sides of the step end.
    expect(fitted((_, z) => (z === 0 ? -0.5 : 0)).steps).toEqual([-0.6, 0.4]);
  });

  it("lifts a garage door too, without a step", () => {
    // No step hides the ground, so the door starts at the ground: 4 cm of sill and the lift.
    expect(fitted(() => 1.3, true)).toEqual({
      door: [2, 1, -Math.fround(2.1), Math.fround(1.26)],
      steps: [],
    });
    expect(fitted(() => 0.04, true).door[3]).toBe(0);
  });

  it("draws no door where the wall ends in the ground", () => {
    expect(fitted(() => 5.8)).toEqual({ door: [0, 0, 0, 0], steps: [] });
  });
});

describe("REQ-079 the downpipe of a wall", () => {
  /** The four values of the door of a wall with these corners (u and height). */
  function pipe(
    corners: readonly (readonly [number, number])[],
    {
      building = 7,
      garage = false,
      storeys = 2,
      number = 2,
      styled = true,
      door = false,
      concrete = false,
      details = 0,
    } = {},
  ) {
    const mesh = new Mesh(new BufferGeometry());
    const { geometry } = mesh;
    const put = (name: string, values: number[], size: number) =>
      geometry.setAttribute(name, new Float32BufferAttribute(values, size));
    put(
      "position",
      corners.flatMap(([u, y]) => [u, y, 0]),
      3,
    );
    put("uv", corners.flat(), 2);
    put(
      "_building",
      corners.map(() => building),
      1,
    );
    put(
      "_wall",
      corners.map(() => number),
      1,
    );
    geometry.setIndex(corners.slice(2).flatMap((_, k) => [0, k + 1, k + 2]));
    const row: HouseStyles[string] = [
      concrete ? "concrete" : "plaster",
      "#eeeeee",
      "roof_tiles",
      storeys,
      details,
      garage,
      door ? [number, 3, 1, 2.1] : null,
    ];
    prepareFacadeGeometry(mesh, styled ? { [building]: row } : {});
    return [...geometry.getAttribute("lookDoor").array.slice(0, 4)].map(
      (value) => +value.toFixed(3),
    );
  }
  const box = (width: number, height = 6): [number, number][] => [
    ...([
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ] as [number, number][]),
  ];

  it("runs beside one end of a wall below a level eave; the number of the house picks the end", () => {
    const ends = new Set(
      Array.from({ length: 12 }, (_, building) => pipe(box(8), { building })[0]),
    );
    expect(ends).toEqual(new Set([0.16, 7.84]));
    expect(pipe(box(8)).slice(1)).toEqual([0, 0, 0]);
    // A low part between two ends of one height is still a level eave.
    expect(
      pipe([
        [0, 0],
        [8, 0],
        [8, 6],
        [4, 5.9],
        [0, 6],
      ])[0],
    ).toBeGreaterThan(0);
  });

  describe("gives way to what is drawn in the first bay", () => {
    /** Houses whose windows have the smallest and the largest half width, 0.5 and 0.7 m. */
    const share = (building: number) => (buildingSeed(building) * 0.618034 + 0.7548777) % 1;
    const houses = Array.from({ length: 400 }, (_, building) => building);
    const small = houses.filter((building) => share(building) < 0.02);
    const wide = houses.filter((building) => share(building) > 0.98);
    const count = (list: number[], width: number, options: Parameters<typeof pipe>[1]) =>
      list.filter((building) => pipe(box(width), { ...options, building })[0]).length;

    it("the wing shutters, which reach twice as far as their window", () => {
      expect([small.length > 0, wide.length > 0]).toEqual([true, true]);
      // Bays of 2.67 m: 1.11 m are free beside the pipe, the shutters reach 1.03 m and 1.26 m.
      expect(count(small, 8, { details: 1 })).toBe(small.length);
      expect(count(wide, 8, { details: 1 })).toBe(0);
      expect(count(wide, 8, { details: 0 })).toBe(wide.length);
      // In narrow bays the leaves are narrower, too: two of them fit beside each window.
      expect(count(wide, 4.6, { details: 1 })).toBe(0);
      // Bays of 3.5 m have room.
      expect(count(wide, 7, { details: 1 })).toBe(wide.length);
    });

    it("the wide windows of schools and offices, and the rails upstairs", () => {
      const large = { concrete: true };
      // Their half width is 41 % of the bay, at most 1.3 m.
      expect(count(wide, 4.6, large)).toBe(0);
      expect(count(wide, 7, large)).toBe(wide.length);
      expect(count(wide, 4.6, {})).toBe(wide.length);
      // A sill stands out by 6 cm and a rail by 7 cm: in bays of 3.15 m only the rail is in the way.
      expect(count(wide, 6.3, large)).toBe(wide.length);
      expect(count(wide, 6.3, { ...large, details: 2 })).toBe(0);
      // The ground floor has no rail.
      expect(count(wide, 6.3, { ...large, details: 2, storeys: 1 })).toBe(wide.length);
    });
  });

  it("is missing below a gable or a slope, where no gutter ends", () => {
    expect(
      pipe([
        [0, 0],
        [8, 0],
        [8, 6],
        [4, 9],
        [0, 6],
      ])[0],
    ).toBe(0);
    expect(
      pipe([
        [0, 0],
        [8, 0],
        [8, 6],
        [0, 4],
      ])[0],
    ).toBe(0);
  });

  it("is missing on short and low walls, garages, sheds, parapets and walls with a door", () => {
    expect(pipe(box(3.9))[0]).toBe(0);
    expect(pipe(box(8, 2.3))[0]).toBe(0);
    expect(pipe(box(8), { garage: true })[0]).toBe(0);
    expect(pipe(box(8), { storeys: 0 })[0]).toBe(0);
    expect(pipe(box(8), { number: -1 })[0]).toBe(0);
    expect(pipe(box(8), { styled: false })[0]).toBe(0);
    expect(pipe(box(8), { door: true })).toEqual([3, 1, 2.1, 0]);
  });
});
