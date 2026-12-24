// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: a sign with the kind and the name at every shop, in one draw call.
import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Texture,
} from "three";
import { describe, expect, it } from "vitest";
import { PLACE_KINDS } from "../../../src/missions/places";
import {
  SIGN_CELL,
  SIGN_HEIGHT,
  SIGN_SIZE,
  createShopSigns,
  layoutShopSign,
  signCells,
} from "../../../src/missions/shopSigns";
import { fakeCanvas, fakeContext } from "../street/fakeCanvas";
import { place } from "./fixtures";

/** Every grapheme is 0.6 em wide. */
const measure = (text: string) => 0.6 * [...new Intl.Segmenter("de").segment(text)].length;

describe("the text of a sign", () => {
  it("keeps a short name in one big line", () => {
    expect(layoutShopSign("Penny", measure)).toEqual({ lines: ["Penny"], font: 64 });
  });

  it("shrinks a longer name, then breaks it in two at a space or hyphen, and never cuts it", () => {
    const shorter = layoutShopSign("Backstube Wünsche", measure);
    expect(shorter.lines).toEqual(["Backstube Wünsche"]);
    expect(shorter.font).toBeCloseTo(464 / (17 * 0.6), 9);
    expect(layoutShopSign("Automobilforum Kuttendreier", measure)).toEqual({
      lines: ["Automobilforum", "Kuttendreier"],
      font: 40,
    });
    const endless = "Donaudampfschifffahrtsgesellschaftskapitän";
    expect(layoutShopSign(endless, measure).lines).toEqual([endless]);
    expect(layoutShopSign(endless, measure).font).toBeCloseTo(464 / (endless.length * 0.6), 9);
    const wide = layoutShopSign("Fahrzeugaufbereitungsmeisterbetrieb Übermüller", measure);
    expect(wide.lines).toEqual(["Fahrzeugaufbereitungsmeisterbetrieb", "Übermüller"]);
    expect(wide.font).toBeCloseTo(464 / (35 * 0.6), 9);
  });

  it("composes accents, so a decomposed umlaut is one character", () => {
    expect(layoutShopSign("Aumu\u0308ller 👩‍🍳", measure).lines).toEqual(["Aum\u00fcller 👩‍🍳"]);
  });
});

describe("the texture atlas", () => {
  it("gives every sign its own cell inside the canvas, below no other", () => {
    const { width, height, cells } = signCells(5);
    expect([width, height]).toEqual([2 * SIGN_CELL.width, 3 * SIGN_CELL.height + 16]);
    expect(new Set(cells.map(({ x, y }) => `${x} ${y}`)).size).toBe(5);
    for (const { x, y } of cells) {
      expect(x + SIGN_CELL.width).toBeLessThanOrEqual(width);
      expect(y + SIGN_CELL.height).toBeLessThanOrEqual(height - 16);
    }
  });
});

describe("the signs in the street", () => {
  const shops = PLACE_KINDS.map((kind, index) =>
    place(kind, 100 * index, 0, { sign: { x: 100 * index, z: 8, heading: -Math.PI / 2 } }),
  );
  /** Houses with a front at z = 8, one per shop; each reaches 10 m to both sides of its sign. */
  const longWalls = (x: number, z: number) => z > 8 && Math.abs(x - 100 * Math.round(x / 100)) < 10;
  function build(places = shops, inHouse = longWalls, houses: BufferGeometry[] = []) {
    const context = {
      ...fakeContext(),
      measureText: (text: string) => ({ width: 40 * text.length }),
    };
    const canvas = fakeCanvas(context);
    const mesh = createShopSigns(places, {
      heightAt: (x) => x / 100,
      inHouse,
      houses,
      canvas,
      anisotropy: 8,
    });
    return { mesh, canvas, calls: context.calls };
  }

  it("are one mesh with one texture and no shadow of their own", () => {
    const { mesh, canvas } = build();
    expect(mesh).toBeInstanceOf(Mesh);
    expect([mesh.name, mesh.castShadow, mesh.children]).toEqual(["Shop signs", false, []]);
    const material = mesh.material as MeshStandardMaterial;
    expect(material).toBeInstanceOf(MeshStandardMaterial);
    expect(material.vertexColors).toBe(true);
    const map = material.map as Texture;
    expect([map.colorSpace, map.anisotropy, map.image]).toEqual([SRGBColorSpace, 8, canvas]);
    const { width, height } = signCells(shops.length);
    expect([canvas.width, canvas.height]).toEqual([width, height]);
  });

  it("show the German kind and the name from the map", () => {
    const { calls } = build();
    const texts = calls.filter(([name]) => name === "fillText").map(([, text]) => text);
    expect(texts).toEqual([
      "Bäckerei",
      "bakery 0",
      "Supermarkt",
      "supermarket 100",
      "Apotheke",
      "pharmacy 200",
      "Autowerkstatt",
      "car_repair 300",
      "Schule",
      "school 400",
    ]);
    // The box around a face takes its colour from a white strip in the lower left corner.
    expect(calls.find(([name]) => name === "fillRect")).toEqual([
      "fillRect",
      0,
      signCells(shops.length).height - 16,
      2 * SIGN_CELL.width,
      16,
    ]);
  });

  it("write a long name on two lines below the kind", () => {
    const [shop] = shops;
    const { calls } = build([
      { ...(shop as (typeof shops)[number]), name: "Ludwig Stocker Hofpfisterei Trudering" },
    ]);
    const middle = SIGN_CELL.width / 2;
    expect(calls.filter(([name]) => name === "fillText").map((call) => call.slice(1, 4))).toEqual([
      ["Bäckerei", middle, 30],
      ["Ludwig Stocker", middle, 74],
      ["Hofpfisterei Trudering", middle, 118],
    ]);
  });

  it("stand just before the wall, above the heads, and face the street", () => {
    const { mesh } = build([shops[2] as (typeof shops)[number]]);
    const { geometry } = mesh as { geometry: BufferGeometry };
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox as NonNullable<BufferGeometry["boundingBox"]>;
    // The wall is at z = 8 and the sign faces north (-z); the ground there is 2 m high.
    expect(max.x - min.x).toBeCloseTo(SIGN_SIZE.width, 3);
    expect((min.x + max.x) / 2).toBeCloseTo(200, 3);
    expect(max.y - min.y).toBeCloseTo(SIGN_SIZE.height, 5);
    expect((min.y + max.y) / 2).toBeCloseTo(2 + SIGN_HEIGHT, 5);
    expect(max.z).toBeLessThanOrEqual(8);
    expect(min.z).toBeGreaterThan(7.7);
    // The face with the text is the frontmost one.
    const normals = geometry.getAttribute("normal");
    const positions = geometry.getAttribute("position");
    const uvs = geometry.getAttribute("uv");
    const front = Array.from({ length: positions.count }, (_, index) => index).filter(
      (index) => Math.abs(positions.getZ(index) - min.z) < 1e-6,
    );
    expect(front).toHaveLength(4);
    for (const index of front) {
      expect(normals.getZ(index)).toBeCloseTo(-1, 5);
      expect(uvs.getX(index) + uvs.getY(index)).toBeGreaterThan(0);
    }
    // Seen from the street, the text runs from the left (east) to the right (west).
    const lowU = front.toSorted((a, b) => uvs.getX(a) - uvs.getX(b))[0] as number;
    expect(positions.getX(lowU)).toBeCloseTo(200 + SIGN_SIZE.width / 2, 3);
  });

  /** The ends of the sign of the third shop, which has its place at x = 200. */
  function ends(inHouse: (x: number, z: number) => boolean) {
    const { geometry } = build([shops[2] as (typeof shops)[number]], inHouse).mesh;
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox as NonNullable<BufferGeometry["boundingBox"]>;
    return { from: min.x, to: max.x, middle: (min.x + max.x) / 2 };
  }
  const wall = (from: number, to: number) => (x: number, z: number) =>
    z > 8 && x >= from && x <= to;

  it("move along the wall until both ends are on it", () => {
    const west = ends(wall(199.3, 210));
    expect(west.from).toBeGreaterThanOrEqual(199.3);
    expect(west.from).toBeLessThan(199.5);
    expect(west.to - west.from).toBeCloseTo(SIGN_SIZE.width, 3);
    const east = ends(wall(190, 200.7));
    expect(east.to).toBeLessThanOrEqual(200.7);
    expect(east.to).toBeGreaterThan(200.5);
    // Both corners are near: the sign takes the free place between them.
    const tight = ends(wall(199.3, 202.9));
    expect(tight.from).toBeGreaterThanOrEqual(199.3);
    expect(tight.to).toBeLessThanOrEqual(202.9);
  });

  it("stay at their place on a long wall, and in the middle of a wall that is too short", () => {
    expect(ends(wall(198.2, 201.8)).middle).toBeCloseTo(200, 3);
    expect(ends(wall(199.5, 201.5)).middle).toBeCloseTo(200.5, 1);
  });

  it("stop at an inner corner, where another wall comes out", () => {
    const wing = (x: number, z: number) => wall(190, 210)(x, z) || (x > 201 && x < 210 && z > 0);
    expect(ends(wing).to).toBeLessThanOrEqual(201);
    expect(ends(wing).to).toBeGreaterThan(200.8);
  });

  /** Walls at z = 8 from the ground at y = 2; each goes from `from` to `to`, with a top at each end. */
  function wallsOf(...walls: { from: number; to: number; tops: [number, number]; z?: number }[]) {
    const corners = walls.flatMap(({ from, to, tops: [a, b], z = 8 }) => [
      ...[from, 2, z, to, 2, z, to, b, z],
      ...[from, 2, z, to, b, z, from, a, z],
    ]);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(corners, 3));
    geometry.computeBoundingSphere();
    return geometry;
  }
  /** Lower and upper edge of the sign of the third shop above the ground, which is 2 m high there. */
  function edges(...houses: BufferGeometry[]) {
    const { geometry } = build([shops[2] as (typeof shops)[number]], longWalls, houses).mesh;
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox as NonNullable<BufferGeometry["boundingBox"]>;
    return [min.y - 2, max.y - 2].map((y) => Math.round(1000 * y) / 1000);
  }
  const usual = [2.35, 3.25];

  it("hang lower on a low wall, 0.1 m below its top, and as high as the others on a high one", () => {
    expect(edges(wallsOf({ from: 190, to: 210, tops: [4.3, 4.3] }))).toEqual([1.3, 2.2]);
    expect(edges(wallsOf({ from: 190, to: 210, tops: [5.34, 5.34] }))).toEqual([2.34, 3.24]);
    expect(edges(wallsOf({ from: 190, to: 210, tops: [5.36, 5.36] }))).toEqual(usual);
    expect(edges(wallsOf({ from: 190, to: 210, tops: [12, 12] }))).toEqual(usual);
  });

  it("stay below the lowest place of a wall over their whole width", () => {
    // The top falls by 0.25 m each metre: 2.5 m above the ground in the middle of the sign, 2.1 m at
    // its end at 201.6.
    const slope = wallsOf({ from: 190, to: 210, tops: [7, 2] });
    expect(edges(slope)).toEqual([1.1, 2]);
    // A low part under one end of the sign counts, also when it is another wall.
    const parts = wallsOf(
      { from: 190, to: 201.2, tops: [12, 12] },
      { from: 201.2, to: 210, tops: [4.5, 4.5] },
    );
    expect(edges(parts)).toEqual([1.5, 2.4]);
  });

  it("follow only the wall that carries them", () => {
    const high = wallsOf({ from: 190, to: 210, tops: [12, 12] });
    // A garden wall 2 m before the house, a shed behind it, one beside it and one far away.
    const others = [
      wallsOf({ from: 190, to: 210, tops: [3, 3], z: 6 }),
      wallsOf({ from: 190, to: 210, tops: [3, 3], z: 10 }),
      wallsOf({ from: 202, to: 210, tops: [3, 3] }),
      wallsOf({ from: 500, to: 510, tops: [3, 3] }),
    ];
    expect(edges(high, ...others)).toEqual(usual);
    expect(edges(...others)).toEqual(usual);
    // The high wall behind a low one does not carry the sign.
    const low = wallsOf({ from: 190, to: 210, tops: [4.3, 4.3] });
    expect(edges(low, wallsOf({ from: 190, to: 210, tops: [12, 12], z: 9 }))).toEqual([1.3, 2.2]);
  });

  /** Most shops stand at an angle to the map and far from its middle. */
  describe("on a turned house", () => {
    const TURN = 0.6;
    const SPOT = { x: -37, z: 61 };
    const [cos, sin] = [Math.cos(TURN), Math.sin(TURN)];
    /** From the sign: metres along the wall and out of it. */
    const toWorld = (along: number, out: number) => ({
      x: SPOT.x + out * cos - along * sin,
      z: SPOT.z + out * sin + along * cos,
    });
    const toSign = (x: number, z: number) => ({
      along: (z - SPOT.z) * cos - (x - SPOT.x) * sin,
      out: (x - SPOT.x) * cos + (z - SPOT.z) * sin,
    });
    const shop = place("pharmacy", -30, 60, { sign: { ...SPOT, heading: TURN } });
    /** A wall along the front of the house, or `out` metres before it, with a top at each end. */
    const front = (from: number, to: number, [a, b]: [number, number], out = 0) => {
      const [near, far] = [toWorld(from, out), toWorld(to, out)];
      const geometry = new BufferGeometry();
      const corners = [
        ...[near.x, -1, near.z, far.x, -1, far.z, far.x, b, far.z],
        ...[near.x, -1, near.z, far.x, b, far.z, near.x, a, near.z],
      ];
      geometry.setAttribute("position", new Float32BufferAttribute(corners, 3));
      geometry.computeBoundingSphere();
      return geometry;
    };
    /** Where the sign is, seen from its place on the map. */
    function sign(from: number, to: number, houses: BufferGeometry[] = []) {
      const inHouse = (x: number, z: number) => {
        const { along, out } = toSign(x, z);
        return out < 0 && out > -8 && along > from && along < to;
      };
      const positions = build([shop], inHouse, houses).mesh.geometry.getAttribute("position");
      const points = Array.from({ length: positions.count }, (_, index) => ({
        ...toSign(positions.getX(index), positions.getZ(index)),
        y: positions.getY(index),
      }));
      const range = (key: "along" | "out" | "y") => {
        const values = points.map((point) => point[key]);
        return [Math.min(...values), Math.max(...values)].map((value) => {
          return Math.round(1000 * value) / 1000;
        });
      };
      return { along: range("along"), out: range("out"), y: range("y") };
    }

    it("lies flat before the wall, 0.03 m from it", () => {
      expect(sign(-20, 20)).toEqual({
        along: [-1.6, 1.6],
        out: [0.03, 0.16],
        // The ground is at x / 100.
        y: [-0.37 + 2.35, -0.37 + 3.25].map((y) => expect.closeTo(y, 3) as number),
      });
    });

    it("moves along the wall, away from the near corner", () => {
      expect(sign(-0.72, 20).along).toEqual([expect.closeTo(-0.6, 3), expect.closeTo(2.6, 3)]);
      expect(sign(-20, 0.72).along).toEqual([expect.closeTo(-2.6, 3), expect.closeTo(0.6, 3)]);
    });

    it("hangs below the lowest place of its own wall", () => {
      // The top falls by 0.1 m each metre: 1.84 m at the end of the sign.
      const own = front(-10, 10, [3, 1]);
      expect(sign(-20, 20, [own]).y).toEqual([expect.closeTo(0.84, 3), expect.closeTo(1.74, 3)]);
      // A low wall 0.2 m before it is another one; one 0.1 m before it is part of it.
      const usual = [expect.closeTo(1.98, 3), expect.closeTo(2.88, 3)];
      const high = front(-10, 10, [9, 9]);
      expect(sign(-20, 20, [high, front(-10, 10, [1, 1], 0.2)]).y).toEqual(usual);
      expect(sign(-20, 20, [front(-10, 10, [2, 2], 0.1)]).y[1]).toBeCloseTo(1.9, 3);
    });
  });

  it("have the colour of their kind, behind white text of the right size", () => {
    const { calls, fills } = painted(shops);
    expect(fills).toEqual([
      ["#ffffff", 0, 432, 1024, 16],
      ["#7a4a1c", 0, 0, 512, 144],
      ["#1f6136", 512, 0, 512, 144],
      ["#9c1f2b", 0, 144, 512, 144],
      ["#24466f", 512, 144, 512, 144],
      ["#4a4f55", 0, 288, 512, 144],
    ]);
    expect(calls.slice(0, 2)).toEqual([
      ["Bäckerei", 256, 30, 464, "600 34px system-ui, sans-serif", "#ffffff"],
      ["bakery 0", 256, 92, 464, "700 64px system-ui, sans-serif", "#ffffff"],
    ]);
  });

  it("each show their own cell of the texture", () => {
    const { geometry } = build().mesh;
    const uvs = geometry.getAttribute("uv");
    const [width, height] = [1024, 448];
    // The face with the text is the last quad of each sign.
    const perSign = uvs.count / shops.length;
    shops.forEach((_, index) => {
      const corners = Array.from({ length: 4 }, (_, corner) => {
        const vertex = (index + 1) * perSign - 4 + corner;
        return [uvs.getX(vertex) * width, (1 - uvs.getY(vertex)) * height].map(Math.round);
      });
      const { x, y } = signCells(shops.length).cells[index] as { x: number; y: number };
      const cell = [
        [x, y],
        [x, y + SIGN_CELL.height],
        [x + SIGN_CELL.width, y],
        [x + SIGN_CELL.width, y + SIGN_CELL.height],
      ];
      expect(new Set(corners.map(String))).toEqual(new Set(cell.map(String)));
    });
  });

  /** What the signs paint, with the colour and the font at that moment. */
  function painted(places: typeof shops) {
    const fills: unknown[][] = [];
    const calls: unknown[][] = [];
    const context = {
      ...{ fillStyle: "", font: "", textAlign: "", textBaseline: "" },
      fillRect: (...area: number[]) => fills.push([context.fillStyle, ...area]),
      fillText: (...text: unknown[]) => calls.push([...text, context.font, context.fillStyle]),
      measureText: (text: string) => ({ width: 40 * text.length }),
    };
    createShopSigns(places, {
      ...{ heightAt: () => 0, inHouse: longWalls, houses: [], anisotropy: 1 },
      canvas: { width: 0, height: 0, getContext: () => context },
    });
    expect([context.textAlign, context.textBaseline]).toEqual(["center", "middle"]);
    return { fills, calls };
  }

  it("need a 2D canvas", () => {
    const canvas = fakeCanvas(null) as Parameters<typeof createShopSigns>[1]["canvas"];
    expect(() =>
      createShopSigns(shops, {
        heightAt: () => 0,
        inHouse: longWalls,
        houses: [],
        canvas,
        anisotropy: 1,
      }),
    ).toThrow("The shop signs need a 2D canvas.");
  });
});
