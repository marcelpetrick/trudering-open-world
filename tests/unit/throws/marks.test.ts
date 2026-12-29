// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096, REQ-097: wet patches and splats of paint: one mesh, cut at each edge, that lie on what was hit.
import { FrontSide, ShaderLib, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import type { Body } from "../../../src/game/bodies";
import { markOf } from "../../../src/throws/burst";
import { stepBalls, type Ball, type Burst } from "../../../src/throws/flight";
import { createMarks, MAX_MARKS, patchMarkShader } from "../../../src/throws/marks";
import { line, yardOf, type Yard } from "./fixtures";

const POINTS = 49;
const INDICES = 216;
const PAINT = 0x2476d1;
const burst = (over: Partial<Burst> = {}): Burst => ({
  ...{ load: "paint", colour: PAINT, on: "ground" as const },
  ...{ x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0 },
  ...over,
});

function setup(yard: Yard = {}) {
  const place = yardOf(yard);
  const marks = createMarks(place.solids);
  const { geometry } = marks.mesh;
  const read = (name: string, vertex: number) => {
    const attribute = geometry.getAttribute(name);
    return Array.from({ length: attribute.itemSize }, (_, axis) =>
      attribute.getComponent(vertex, axis),
    );
  };
  /** The points of a slot: where they are, their place in the shape, and whether they show. */
  const points = (slot = 0, count = POINTS) =>
    Array.from({ length: count }, (_, index) => {
      const vertex = slot * POINTS + index;
      const [u = 0, v = 0, on = 0] = read("markPlace", vertex);
      return {
        at: new Vector3(...(read("position", vertex) as [number, number, number])),
        u,
        v,
        on,
      };
    });
  /** The corners of the triangles of a slot that have an area. */
  const triangles = (slot = 0) => {
    const index = geometry.getIndex()?.array ?? [];
    return Array.from({ length: INDICES / 3 }, (_, triangle) =>
      Array.from(index.slice(slot * INDICES + triangle * 3, slot * INDICES + triangle * 3 + 3)),
    ).filter(([a, b]) => a !== b);
  };
  /** The numbers of the points of this slot that show. */
  const shown = (slot = 0) => points(slot).flatMap(({ on }, index) => (on === 1 ? [index] : []));
  return { ...place, marks, geometry, read, points, triangles, shown };
}

describe("a mark on the ground", () => {
  it("is a grid of 7 by 7 points that follows the ground", () => {
    const { marks, points, triangles } = setup({ groundAt: (x) => x / 20 });
    marks.add(burst({ ny: 1 }), 2.4, 1);
    const all = points();
    for (const { at, on } of all) {
      expect(at.y - at.x / 20).toBeCloseTo(0.01, 6);
      expect(on).toBe(1);
    }
    const xs = [...new Set(all.map(({ at }) => at.x.toFixed(3)))].map(Number);
    expect(xs.sort((a, b) => a - b)).toEqual([-1.2, -0.8, -0.4, 0, 0.4, 0.8, 1.2]);
    expect(triangles()).toHaveLength(72);
  });

  it("looks up, and ends before a wall and at the edge of a bridge", () => {
    const wall = { x0: 0.75, x1: 4, z0: -5, z1: 5, top: 5 };
    const { marks, geometry, points, triangles } = setup({
      houses: [wall],
      groundAt: (_, z) => (z > 1 ? -5 : 0),
    });
    marks.add(burst(), 2.4, 1);
    for (const { at, on } of points()) {
      const free = Math.abs(at.x - 0.8) > 0.1 && at.z < 1;
      expect(on, `${at.x} ${at.z}`).toBe(Number(free));
    }
    const position = geometry.getAttribute("position");
    const corner = (vertex: number) => new Vector3().fromBufferAttribute(position, vertex);
    for (const [a = 0, b = 0, c = 0] of triangles().slice(0, 4)) {
      const side = corner(b)
        .sub(corner(a))
        .cross(corner(c).sub(corner(a)));
      expect(side.y).toBeGreaterThan(0);
    }
  });
});

describe("a mark of a balloon that has really fallen", () => {
  /** Drops one ball and gives its burst to the marks, as the game does. */
  function fall(yard: Yard, { vx, vy, vz }: Pick<Ball, "vx" | "vy" | "vz">, bodies: Body[] = []) {
    const { solids, groundAt } = yardOf(yard);
    const { marks, points } = setup(yard);
    const ball = { x: 0.1, y: groundAt(0, 0) + 6, z: 0.2, vx, vy, vz, age: 0 };
    const balls: Ball[] = [{ ...ball, load: "paint", colour: PAINT }];
    const bursts: Burst[] = [];
    const world = { solids, bodies: () => bodies, people: () => [] };
    while (balls.length > 0) stepBalls(balls, world, (burst) => bursts.push(burst));
    const { at, size } = markOf(bursts[0] as Burst, groundAt);
    marks.add(at, size, 1);
    return { on: bursts[0]?.on, points: points(), groundAt };
  }
  const grounds: readonly (readonly [string, NonNullable<Yard["groundAt"]>])[] = [
    ["level ground", () => 3],
    ["a slope", (x) => 0.3 * x],
    ["a slope across", (x, z) => 0.2 * x - 0.22 * z],
  ];
  const ways = [
    { vx: 0, vy: 0, vz: 0 },
    { vx: 14, vy: -3, vz: 0 },
    { vx: -20, vy: -30, vz: 25 },
  ];

  it.each(grounds)("shows all of its points on %s", (_, groundAt) => {
    for (const way of ways) {
      const { on, points } = fall({ groundAt }, way);
      expect(on).toBe("ground");
      expect(points.filter((point) => point.on === 1)).toHaveLength(POINTS);
      for (const { at } of points) {
        expect(at.y - groundAt(at.x, at.z)).toBeGreaterThan(0.005);
        expect(at.y - groundAt(at.x, at.z)).toBeLessThan(0.02);
      }
    }
  });

  it.each(grounds)("lies whole below a car that was hit on %s", (_, groundAt) => {
    const car = { x: 0, z: 0, heading: 0, halfLength: 2.2, halfWidth: 0.9 } as Body;
    const { on, points } = fall({ groundAt }, ways[0] as (typeof ways)[0], [car]);
    expect(on).toBe("body");
    expect(points.filter((point) => point.on === 1)).toHaveLength(POINTS);
  });
});

it("climbs an ordinary kerb", () => {
  const { marks, points } = setup({ groundAt: (_, z) => (z > 1 ? 0.12 : 0) });
  marks.add(burst(), 2.4, 1);
  expect(points().every(({ on }) => on === 1)).toBe(true);
  const heights = points().map(({ at }) => (at.z > 1 ? at.y - 0.12 : at.y));
  expect(heights.every((height) => Math.abs(height - 0.01) < 1e-5)).toBe(true);
  expect(points().some(({ at }) => at.z > 1)).toBe(true);
});

describe("a mark on a wall", () => {
  const houses = [{ x0: -1, x1: 9, z0: 5, z1: 9, top: 6 }];
  const onWall = burst({ on: "house", x: 0, y: 3, z: 5, ny: 0, nz: -1 });

  it("stands upright on it, and shows nothing beyond the corner of the house", () => {
    const { marks, points, read } = setup({ houses });
    marks.add(onWall, 2.4, 1);
    for (const { at, u, v, on } of points()) {
      expect(at.z).toBeCloseTo(4.99, 5);
      // Up is up, and u and v run from -1 to 1 over the mark.
      expect(at.y - 3).toBeCloseTo(v * 1.2, 5);
      expect(Math.abs(at.x)).toBeCloseTo(Math.abs(u) * 1.2, 5);
      expect(on).toBe(Number(at.x > -1.01));
    }
    expect(read("normal", 0)).toEqual([0, 0, -1]);
  });

  it("ends below the eave", () => {
    const { marks, points } = setup({ houses });
    marks.add({ ...onWall, x: 4, y: 5.5 }, 2.4, 1);
    for (const { at, on } of points()) expect(on, `${at.y}`).toBe(Number(at.y < 6));
  });

  it("runs down in 2 to 5 lines of paint; water and a flat mark do not", () => {
    const { marks, read } = setup({ houses });
    const runsOf = (slot: number) => read("markLook", slot * POINTS)[3];
    for (let seed = 0; seed < 40; seed++) marks.add(onWall, 2.4, seed);
    const runs = Array.from({ length: 40 }, (_, slot) => runsOf(slot));
    expect(new Set(runs)).toEqual(new Set([2, 3, 4, 5]));
    marks.add({ ...onWall, load: "water" }, 2.4, 1);
    marks.add(burst(), 2.4, 1);
    // A steep roof carries runs too, a flat one and the lower side of a balcony none.
    marks.add({ ...onWall, y: 6, ny: 1, nz: 0 }, 2.4, 1);
    marks.add({ ...onWall, ny: -1, nz: 0 }, 2.4, 1);
    marks.add({ ...onWall, ny: 0.4, nz: -0.9165 }, 2.4, 1);
    expect([40, 41, 42, 43].map(runsOf)).toEqual([0, 0, 0, 0]);
    expect(runsOf(44)).toBeGreaterThan(1);
  });

  it("is cut to the height of a fence", () => {
    const { marks, points } = setup({ street: { fences: [line([-9, 5], [9, 5], 1.3)] } });
    marks.add(burst({ on: "barrier", y: 0.8, z: 4.975, ny: 0, nz: -1 }), 2.4, 1);
    const shown = points().filter(({ on }) => on === 1);
    expect(shown.length).toBeGreaterThan(6);
    for (const { at } of shown) {
      expect(at.y).toBeGreaterThan(0);
      expect(at.y).toBeLessThan(1.3);
    }
  });
});

describe("a mark on a tree or a post", () => {
  const trees = [{ x: 0, z: 0, height: 12, kind: 0, variant: 0 }] as const;
  const blobs = (count: number) => Array.from({ length: count }, (_, blob) => blob * 4);

  it("is 5 to 7 small blobs that lie on the trunk", () => {
    const { solids } = yardOf({ trees });
    const depth = solids.touch(0.45, 1.5, 0, 0.25);
    const x = 0.45 - (0.25 - depth);
    const counts = new Set<number>();
    for (let seed = 0; seed < 30; seed++) {
      const { marks, points, read, triangles } = setup({ trees });
      marks.add(burst({ on: "plant", x, y: 1.5, nx: 1, ny: 0 }), 2.4, seed);
      const count = triangles().length / 2;
      counts.add(count);
      const all = points(0, count * 4);
      for (const first of blobs(count)) {
        const quad = all.slice(first, first + 4);
        const middle = quad.reduce((sum, { at }) => sum.add(at), new Vector3()).divideScalar(4);
        expect(Math.hypot(middle.x, middle.z)).toBeCloseTo(x + 0.01, 1);
        expect(Math.abs(middle.y - 1.5)).toBeLessThan(0.5);
        const wide = (quad[0]?.at as Vector3).distanceTo(quad[1]?.at as Vector3);
        expect(wide).toBeGreaterThan(0.1);
        expect(wide).toBeLessThan(0.4);
        // They show without the test of the edges, in a shape of their own.
        expect(quad.map(({ on }) => on)).toEqual([1, 1, 1, 1]);
        expect(quad.map(({ u, v }) => [u, v])).toEqual([
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ]);
        expect(read("markLook", first)[3]).toBe(-1);
      }
    }
    expect(counts).toEqual(new Set([5, 6, 7]));
  });

  it("is smaller on a lamp, and leaves out what would be above its top", () => {
    const street = { lamps: [[0, 0, 0]] } as unknown as NonNullable<Yard["street"]>;
    const wide = ({ y }: { y: number }) => {
      const { marks, points, triangles } = setup({ street });
      marks.add(burst({ on: "thing", x: -0.07, y, nx: -1, ny: 0 }), 2.4, 4);
      const count = triangles().length / 2;
      const all = points(0, count * 4);
      return {
        count,
        sizes: blobs(count).map((at) => all[at]?.at.distanceTo(all[at + 1]?.at as never)),
      };
    };
    const { count, sizes } = wide({ y: 2 });
    expect(count).toBeGreaterThanOrEqual(5);
    expect(Math.max(...(sizes as number[]))).toBeLessThan(0.15);
    // Nothing is there any more: no blob hangs in the air.
    expect(wide({ y: 9 }).count).toBe(0);
  });
});

describe("a mark on something that breaks", () => {
  const fences = [line([-10, 5], [10, 5], 1.2)];
  const onFence = (x: number) => burst({ on: "barrier", x, y: 0.6, z: 4.975, ny: 0, nz: -1 });
  /** A car drives through the fence at x = 0. */
  function crash({ breakables }: ReturnType<typeof setup>) {
    const item = [...breakables.grid.cells.values()].flat()[0] as object;
    const contact = { kind: "fence", point: [0, 4.975], normal: [0, -1], impactSpeed: 15 } as const;
    const car = { x: 0, z: 3, heading: 0, speed: 15, mass: 1300, width: 1.8 };
    expect(breakables.strike(item, contact, car)?.kind).toBe("fence");
  }

  it("goes where the fence is gone, and stays where it stands", () => {
    const yard = setup({ street: { fences } });
    const { marks, points, shown, solids } = yard;
    // The second one crosses the end of the opening, the third one is far from it.
    for (const x of [0, 1.8, 6]) marks.add(onFence(x), 2.4, 1);
    const before = [0, 1, 2].map(shown);
    expect(before.map(({ length }) => length)).toEqual([21, 21, 21]);
    crash(yard);
    marks.recheck(0, 5, 4);
    const stands = (slot: number) =>
      before[slot]?.filter((index) => {
        const { x, y } = points(slot)[index]?.at as Vector3;
        return solids.touch(x, Math.min(y, 1), 4.9, 0.1) > 0;
      });
    expect(shown(0)).toEqual([]);
    expect(shown(1)).toEqual(stands(1));
    expect(shown(1).length).toBeGreaterThan(0);
    expect(shown(1).length).toBeLessThan(21);
    expect(shown(2)).toEqual(before[2]);
  });

  it("keeps what is farther away than the radius", () => {
    const yard = setup({ street: { fences } });
    const { marks, points, shown } = yard;
    marks.add(onFence(0), 2.4, 1);
    const before = shown();
    crash(yard);
    marks.recheck(1.2, 4.965, 0.5);
    const far = before.filter((index) => (points()[index]?.at.x ?? NaN) < 0.7);
    expect(shown()).toEqual(far);
    expect(far.length).toBeGreaterThan(0);
    expect(far.length).toBeLessThan(before.length);
  });

  it("sends only the slots that changed", () => {
    const yard = setup({ street: { fences } });
    const { marks, geometry } = yard;
    for (const x of [6, 0]) marks.add(onFence(x), 2.4, 1);
    const attributes = Object.values(geometry.attributes) as unknown as {
      itemSize: number;
      updateRanges: unknown[];
      clearUpdateRanges(): void;
    }[];
    const sent = () => {
      const ranges = attributes.flatMap(({ updateRanges }) => [...updateRanges]);
      for (const attribute of attributes) attribute.clearUpdateRanges();
      return ranges;
    };
    sent();
    marks.recheck(0, 5, 100);
    expect(sent()).toEqual([]);
    crash(yard);
    marks.recheck(0, 5, 100);
    expect(sent()).toEqual([{ start: POINTS * 4, count: POINTS * 4 }]);
  });

  it("stays on the ground, a house, a trunk and a lamp while nothing there breaks", () => {
    const { marks, shown } = setup({
      houses: [{ x0: 20, x1: 30, z0: 0, z1: 9, top: 6 }],
      trees: [{ x: 0, z: 0, height: 12, kind: 0, variant: 0 }],
      street: { lamps: [[10, 0, 0]] } as never,
      groundAt: (x) => x / 50,
    });
    marks.add(burst({ x: 5, y: 0.1 }), 2.4, 1);
    marks.add(burst({ on: "house", x: 20, y: 3, z: 4, nx: -1, ny: 0 }), 2.4, 1);
    // Low on the trunk and on the pole, too, where the ground is near.
    for (const y of [0.3, 1.5]) {
      marks.add(burst({ on: "plant", x: 0.41, y, nx: 1, ny: 0 }), 2.4, 1);
      marks.add(burst({ on: "thing", x: 9.93, y: y + 0.2, nx: -1, ny: 0 }), 2.4, 1);
    }
    const before = [0, 1, 2, 3, 4, 5].map(shown);
    for (const points of before) expect(points.length).toBeGreaterThan(8);
    marks.recheck(10, 0, 100);
    expect([0, 1, 2, 3, 4, 5].map(shown)).toEqual(before);
  });

  it("goes from a felled tree and a broken lamp, and stays on their neighbours", () => {
    const tree = (z: number) => ({ x: 0, z, height: 12, kind: 0, variant: 0 }) as const;
    const { marks, shown, now, posts } = setup({
      trees: [tree(0), tree(20)],
      street: {
        lamps: [
          [10, 0, 0],
          [10, 20, 0],
        ],
      } as never,
    });
    for (const z of [0, 20]) {
      marks.add(burst({ on: "plant", x: 0.41, y: 1.5, z, nx: 1, ny: 0 }), 2.4, 1);
      marks.add(burst({ on: "thing", x: 9.93, y: 1.5, z, nx: -1, ny: 0 }), 2.4, 1);
    }
    const before = [2, 3].map(shown);
    now.grid = createCarCollisionGrid([], [{ x: 0, z: 20, radius: 0.3 }]);
    posts.hit(0, 90, [0, 1], [0, 1]);
    marks.recheck(5, 0, 50);
    expect([0, 1].map(shown)).toEqual([[], []]);
    expect([2, 3].map(shown)).toEqual(before);
  });

  it("is looked at in every slot in use, also after the oldest place was taken", () => {
    const yard = setup({ street: { fences } });
    for (let i = 0; i <= MAX_MARKS; i++) yard.marks.add(onFence(0), 2.4, i);
    crash(yard);
    yard.marks.recheck(0, 5, 4);
    for (let slot = 0; slot < MAX_MARKS; slot++) expect(yard.shown(slot)).toEqual([]);
  });
});

describe("the store", () => {
  it("draws nothing without a mark, and belongs to no scene before its shader is ready", () => {
    const { marks } = setup();
    expect(marks.mesh.parent).toBeNull();
    expect([marks.mesh.visible, marks.count]).toEqual([false, 0]);
    expect(marks.mesh.frustumCulled).toBe(false);
    expect(marks.mesh.receiveShadow).toBe(true);
    expect(marks.mesh.castShadow).toBe(false);
    marks.add(burst(), 2.4, 1);
    expect([marks.mesh.visible, marks.count]).toEqual([true, 1]);
    marks.clear();
    expect([marks.mesh.visible, marks.count]).toEqual([false, 0]);
  });

  it("puts the 65th mark in the place of the first, and draws the newest one last", () => {
    const { marks, geometry, points } = setup();
    for (let x = 0; x < MAX_MARKS; x++) marks.add(burst({ x: 10 * x }), 2.4, x);
    expect(MAX_MARKS).toBe(64);
    expect(geometry.drawRange).toEqual({ start: 0, count: 64 * INDICES });
    marks.add(burst({ x: 7000 }), 2.4, 65);
    expect(points(0)[24]?.at.x).toBeCloseTo(7000, 3);
    expect(points(1)[24]?.at.x).toBeCloseTo(10, 3);
    expect(marks.count).toBe(64);
    expect(geometry.drawRange).toEqual({ start: INDICES, count: 64 * INDICES });
    const index = geometry.getIndex()?.array ?? [];
    // The end of the range is the slot of the newest mark.
    expect(Math.floor((index[65 * INDICES - 1] as number) / POINTS)).toBe(0);
    expect(index.slice(0, INDICES)).toEqual(index.slice(64 * INDICES, 65 * INDICES));
  });

  it("sends only the slot of a new mark to the graphics card", () => {
    const { marks, geometry } = setup();
    marks.add(burst(), 2.4, 1);
    const position = geometry.getAttribute("position") as unknown as {
      updateRanges: unknown[];
      clearUpdateRanges(): void;
    };
    position.clearUpdateRanges();
    marks.add(burst(), 2.4, 1);
    expect(position.updateRanges).toEqual([{ start: 3 * POINTS, count: 3 * POINTS }]);
  });

  it("dries water after 12 s and takes paint away after 130 s, in any order", () => {
    const { marks, geometry } = setup();
    marks.add(burst(), 2.4, 1);
    marks.add(burst({ load: "water" }), 2.4, 2);
    marks.add(burst(), 2.4, 3);
    marks.update(11.9);
    expect(marks.count).toBe(3);
    marks.update(0.2);
    // The dry patch is between two splats: it stays in the range, and the shader hides it.
    expect(marks.count).toBe(2);
    expect(geometry.drawRange).toEqual({ start: 0, count: 3 * INDICES });
    marks.update(117.8);
    expect([marks.count, marks.mesh.visible]).toEqual([2, true]);
    marks.update(0.2);
    expect([marks.count, marks.mesh.visible]).toEqual([0, false]);
    marks.add(burst({ load: "water" }), 2.4, 2);
    expect(geometry.drawRange).toEqual({ start: 3 * INDICES, count: INDICES });
  });

  it("keeps the colour of the paint, and makes a wet place dark", () => {
    const { marks, read } = setup();
    marks.add(burst({ colour: 0xff0000 }), 2.4, 1);
    marks.update(3);
    marks.add(burst({ load: "water", colour: 0x8fd0ff }), 2.4, 1);
    expect(read("markLook", 0).slice(0, 3)).toEqual([1, 0, 0]);
    expect(Math.max(...read("markLook", POINTS).slice(0, 3))).toBeLessThan(0.05);
    // Time of birth, and 1 for water.
    expect([read("markLife", 0), read("markLife", POINTS)]).toEqual([
      [0, 0],
      [3, 1],
    ]);
  });
});

describe("the material", () => {
  it("takes light, writes no depth and lies in front of the surface", () => {
    const material = setup().marks.mesh.material;
    expect(material.type).toBe("MeshLambertMaterial");
    expect([material.transparent, material.depthWrite, material.side]).toEqual([
      true,
      false,
      FrontSide,
    ]);
    expect([material.polygonOffset, material.polygonOffsetFactor]).toEqual([true, -2]);
    expect(material.customProgramCacheKey()).toBe("throw marks");
  });

  it("puts its lines into the shaders of three.js, with the clock of the marks", () => {
    const { marks } = setup();
    const { vertexShader, fragmentShader } = ShaderLib.lambert;
    const shader = {
      vertexShader,
      fragmentShader,
      uniforms: {} as Record<string, { value: unknown }>,
    };
    const material = marks.mesh.material;
    material.onBeforeCompile(shader as never, undefined as never);
    marks.update(2);
    expect(shader.uniforms.markTime?.value).toBe(2);
    const after = (text: string, a: string, b: string) => text.indexOf(b) - text.indexOf(a);
    expect(shader.vertexShader).toContain("attribute vec4 markPlace;");
    expect(
      after(shader.vertexShader, "#include <project_vertex>", "projectionMatrix * mvPosition"),
    ).toBeGreaterThan(0);
    expect(after(shader.fragmentShader, "void main", "diffuseColor = vec4(")).toBeGreaterThan(0);
    expect(shader.fragmentShader).toContain("flat varying vec3 markTint;");
    expect(() => {
      patchMarkShader({ ...shader, vertexShader: "void main() {}" }, { value: 0 });
    }).toThrow("project_vertex");
  });
});
