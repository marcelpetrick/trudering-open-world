// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { TRUNK_RADIUS, createCollider, parseCollision, type Point } from "../../src/game/collision";

/** Encodes rings in the collision.bin layout. */
function encode(rings: Point[][]) {
  const size = 4 + rings.reduce((sum, ring) => sum + 2 + 8 * ring.length, 0);
  const data = new DataView(new ArrayBuffer(size));
  data.setUint32(0, rings.length, true);
  let offset = 4;
  for (const ring of rings) {
    data.setUint16(offset, ring.length, true);
    offset += 2;
    for (const { x, z } of ring) {
      data.setFloat32(offset, x, true);
      data.setFloat32(offset + 4, z, true);
      offset += 8;
    }
  }
  return data.buffer;
}

/** A square with positive shoelace area (the writer's outer-ring order). */
function square(x0: number, z0: number, size: number): Point[] {
  return [
    { x: x0, z: z0 },
    { x: x0 + size, z: z0 },
    { x: x0 + size, z: z0 + size },
    { x: x0, z: z0 + size },
  ];
}

describe("parseCollision", () => {
  it("reads rings of little-endian float32 points", () => {
    const rings = [
      square(0, 0, 10),
      [
        { x: 1.5, z: -2.25 },
        { x: 3, z: 0 },
        { x: 0, z: 4 },
      ],
    ];
    expect(parseCollision(encode(rings))).toEqual(rings);
  });
  it("reads an empty file with zero rings", () => {
    expect(parseCollision(encode([]))).toEqual([]);
  });
  it("rejects data that ends inside a ring", () => {
    const bytes = encode([square(0, 0, 1)]).slice(0, 20);
    expect(() => parseCollision(bytes)).toThrow("Collision data ends inside ring 0.");
  });
  it("rejects a ring count larger than the rings in the file", () => {
    const bytes = encode([square(0, 0, 1)]);
    new DataView(bytes).setUint32(0, 2, true);
    expect(() => parseCollision(bytes)).toThrow("Collision data ends inside ring 1.");
  });
  it("rejects data without a ring count", () => {
    expect(() => parseCollision(new ArrayBuffer(2))).toThrow("Collision data ends inside ring 0.");
  });
  it("rejects trailing bytes", () => {
    const bytes = new Uint8Array(encode([square(0, 0, 1)]).byteLength + 3);
    bytes.set(new Uint8Array(encode([square(0, 0, 1)])));
    expect(() => parseCollision(bytes.buffer)).toThrow("Collision data has 3 extra bytes.");
  });
  it("rejects a ring with fewer than 3 points", () => {
    expect(() =>
      parseCollision(
        encode([
          [
            { x: 0, z: 0 },
            { x: 1, z: 0 },
          ],
        ]),
      ),
    ).toThrow("Collision ring 0 has 2 points; a footprint needs at least 3.");
  });
});

describe("insideFootprint", () => {
  const hole = square(4, 4, 2).reverse();
  const collider = createCollider([square(0, 0, 10), hole, square(8, 0, 4)], []);
  it("is true inside and false outside a footprint", () => {
    expect(collider.insideFootprint(2, 5)).toBe(true);
    expect(collider.insideFootprint(-1, 5)).toBe(false);
    expect(collider.insideFootprint(5, 20)).toBe(false);
  });
  it("treats a hole (reversed ring) as outside", () => {
    expect(collider.insideFootprint(5, 5)).toBe(false);
  });
  it("treats the overlap of two footprints as inside", () => {
    expect(collider.insideFootprint(9, 2)).toBe(true);
  });
  it("ignores an empty ring", () => {
    const withEmpty = createCollider([[], square(0, 0, 10)], []);
    expect(withEmpty.insideFootprint(2, 5)).toBe(true);
    expect(withEmpty.clearance(12, 5, 5)).toBeCloseTo(2, 6);
  });
  it("is false far away from all data", () => {
    expect(collider.insideFootprint(500, -500)).toBe(false);
  });
});

describe("clearance", () => {
  const collider = createCollider([square(0, 0, 10)], [{ x: 20, z: 5 }]);
  it("measures the distance to the nearest wall", () => {
    expect(collider.clearance(12, 5, 5)).toBeCloseTo(2, 6);
    expect(collider.clearance(-1, -1, 5)).toBeCloseTo(Math.SQRT2, 6);
  });
  it("measures the distance to the surface of a trunk", () => {
    expect(collider.clearance(20, 7, 5)).toBeCloseTo(2 - TRUNK_RADIUS, 6);
    expect(TRUNK_RADIUS).toBe(0.25);
  });
  it("returns the range when nothing is closer", () => {
    expect(collider.clearance(5, 40, 3)).toBe(3);
  });
});

describe("resolve", () => {
  const radius = 0.3;
  const collider = createCollider([square(0, 0, 10)], [{ x: 20, z: 5 }]);
  it("keeps a free move unchanged", () => {
    expect(collider.resolve(15, 5, 15.1, 5, radius)).toEqual({ x: 15.1, z: 5 });
  });
  it("pushes the capsule out of a wall to its radius", () => {
    const next = collider.resolve(10.35, 5, 10.2, 5, radius);
    expect(next.x).toBeCloseTo(10.3, 6);
    expect(next.z).toBe(5);
  });
  it("slides along a wall when moving at an angle", () => {
    const next = collider.resolve(10.3, 5, 10.25, 5.05, radius);
    expect(next.x).toBeCloseTo(10.3, 6);
    expect(next.z).toBeCloseTo(5.05, 6);
  });
  it("uses the outward normal when the centre lies exactly on a wall", () => {
    const next = collider.resolve(10.4, 5, 10, 5, radius);
    expect(next.x).toBeCloseTo(10.3, 6);
    expect(next.z).toBeCloseTo(5, 6);
  });
  it("pushes the capsule out of a tree trunk", () => {
    const next = collider.resolve(20, 5.6, 20, 5.5, radius);
    expect(next.x).toBeCloseTo(20, 6);
    expect(next.z).toBeCloseTo(5 + radius + TRUNK_RADIUS, 6);
  });
  it("pushes out of a trunk when standing exactly on its centre", () => {
    const next = collider.resolve(20, 6, 20, 5, radius);
    expect(next.x).toBeCloseTo(20 + radius + TRUNK_RADIUS, 6);
    expect(next.z).toBeCloseTo(5, 6);
  });
  it("pushes out of an outer corner diagonally", () => {
    const next = collider.resolve(10.3, 10.3, 10.15, 10.15, radius);
    expect(Math.hypot(next.x - 10, next.z - 10)).toBeCloseTo(radius, 6);
  });
  it("keeps the previous position when the gap is too narrow", () => {
    const narrow = createCollider([square(0, 0, 10), square(10.4, 0, 10)], []);
    expect(narrow.resolve(10.2, 11, 10.2, 5, radius)).toEqual({ x: 10.2, z: 11 });
  });
  it("keeps the previous position when a move ends inside a footprint", () => {
    expect(collider.resolve(-1, 5, 5, 5, radius)).toEqual({ x: -1, z: 5 });
  });
  it("skips walls of zero length", () => {
    const spiky = createCollider(
      [
        [
          { x: 0, z: 0 },
          { x: 10, z: 0 },
          { x: 10, z: 0 },
          { x: 10, z: 10 },
        ],
      ],
      [],
    );
    const next = spiky.resolve(10.35, 5, 10.2, 5, radius);
    expect(next.x).toBeCloseTo(10.3, 6);
  });
});

/** Most houses stand far from the origin and at an angle, so nothing may depend on either. */
describe("a turned house far from the origin", () => {
  const TURN = 0.6;
  const CENTRE = { x: -37.3, z: 61.9 };
  const HALF = { u: 7, v: 3 };
  const [cos, sin] = [Math.cos(TURN), Math.sin(TURN)];
  /** From the frame of the house to the world. */
  const world = (u: number, v: number): Point => ({
    x: CENTRE.x + u * cos - v * sin,
    z: CENTRE.z + u * sin + v * cos,
  });
  const ring = [
    world(-HALF.u, -HALF.v),
    world(HALF.u, -HALF.v),
    world(HALF.u, HALF.v),
    world(-HALF.u, HALF.v),
  ];
  // The trunk stands 5 m beside the long wall.
  const trunk = world(0, HALF.v + 5);
  const collider = createCollider([ring, [...ring].reverse(), ring], [trunk]);

  it("is solid exactly inside its walls", () => {
    for (let u = -9.05; u < 10; u += 0.7)
      for (let v = -5.05; v < 6; v += 0.7) {
        const { x, z } = world(u, v);
        const inside = Math.abs(u) < HALF.u && Math.abs(v) < HALF.v;
        expect(collider.insideFootprint(x, z), `${u} ${v}`).toBe(inside);
      }
  });

  it("measures the distance to each wall, each corner and the trunk", () => {
    const clearance = (u: number, v: number) => {
      const { x, z } = world(u, v);
      return collider.clearance(x, z, 4);
    };
    expect(clearance(3, -4)).toBeCloseTo(1, 9);
    expect(clearance(-5, 5)).toBeCloseTo(2, 9);
    expect(clearance(9, 1)).toBeCloseTo(2, 9);
    expect(clearance(-7.5, 0)).toBeCloseTo(0.5, 9);
    expect(clearance(7.3, 3.4)).toBeCloseTo(0.5, 9);
    expect(clearance(1, 8)).toBeCloseTo(1 - TRUNK_RADIUS, 9);
    expect(clearance(0, 5)).toBeCloseTo(2, 9);
  });

  it("pushes the capsule straight out of the wall and out of the trunk, and says which it was", () => {
    const seen: string[] = [];
    const push = (u: number, v: number) => {
      const from = world(-9, v);
      const to = world(u, v);
      const next = collider.resolve(from.x, from.z, to.x, to.z, 0.3, (what) => seen.push(what));
      const [dx, dz] = [next.x - CENTRE.x, next.z - CENTRE.z];
      return [dx * cos + dz * sin, dz * cos - dx * sin];
    };
    expect(push(2, 3.1)).toEqual([expect.closeTo(2, 9), expect.closeTo(3.3, 9)]);
    expect(push(2, -3.2)).toEqual([expect.closeTo(2, 9), expect.closeTo(-3.3, 9)]);
    expect(new Set(seen.splice(0))).toEqual(new Set(["wall"]));
    expect(push(0.1, 8)).toEqual([expect.closeTo(0.3 + TRUNK_RADIUS, 9), expect.closeTo(8, 9)]);
    expect(seen.splice(0)).toEqual(["trunk"]);
    // Inside the house there is no way out: back to the start.
    expect(push(0, 0)).toEqual([expect.closeTo(-9, 9), expect.closeTo(0, 9)]);
    expect(seen).toEqual(["blocked"]);
  });
});

describe("removeTrunk (REQ-059)", () => {
  // The first trunk stands on the border of four grid cells.
  const trunks = [
    { x: 16, z: 16 },
    { x: 16.4, z: 16 },
  ];
  it("lets the walker pass where the tree stood, and keeps its neighbour", () => {
    const collider = createCollider([], trunks);
    expect(collider.resolve(15.4, 16, 15.6, 16, 0.3).x).toBeCloseTo(15.45, 6);
    collider.removeTrunk(16, 16);
    expect(collider.resolve(15.4, 16, 15.6, 16, 0.3)).toEqual({ x: 15.6, z: 16 });
    expect(collider.resolve(15.7, 16, 15.95, 16, 0.3).x).toBeCloseTo(15.85, 6);
    for (const [x, z] of [
      [15.5, 15.5],
      [15.5, 16.5],
    ] as const)
      expect(collider.clearance(x, z, 5)).toBeCloseTo(Math.hypot(0.9, 0.5) - TRUNK_RADIUS, 6);
  });
  it("finds a trunk from the next grid cell, and no longer after it fell", () => {
    // Each trunk reaches 0.15 m over a border of the 4 m cells; the search area does not.
    for (const [x, z, fromX, fromZ] of [
      [16.1, 18, 15.6, 18],
      [15.9, 18, 16.4, 18],
      [18, 16.1, 18, 15.6],
      [18, 15.9, 18, 16.4],
    ] as const) {
      const collider = createCollider([], [{ x, z }]);
      expect(collider.clearance(fromX, fromZ, 0.3)).toBeCloseTo(0.25, 9);
      collider.removeTrunk(x, z);
      expect(collider.clearance(fromX, fromZ, 0.3)).toBe(0.3);
    }
  });
  it("changes nothing where no trunk has that exact place", () => {
    const collider = createCollider([square(0, 0, 10)], trunks);
    collider.removeTrunk(16, 16.1);
    collider.removeTrunk(16.1, 16);
    collider.removeTrunk(500, 500);
    expect(collider.clearance(15, 16, 5)).toBeCloseTo(0.75, 6);
    expect(collider.clearance(12, 5, 5)).toBeCloseTo(2, 6);
  });
});
