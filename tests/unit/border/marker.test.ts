// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-102: the red line and its posts: near the player only, on the ground, and in no house.
import { Matrix4, Vector3, type InstancedMesh, type Mesh } from "three";
import { describe, expect, it, vi } from "vitest";
import {
  createMarker,
  MOST_POINTS,
  MOST_POSTS,
  SHOWS,
  type MarkerWorld,
} from "../../../src/border/marker";
import { createBorder } from "../../../src/border/shape";

const never = () => false;
/** The ground rises to the east. */
const groundAt = vi.fn((x: number) => 500 + x / 10);

function setup(more: Partial<MarkerWorld> = {}) {
  groundAt.mockClear();
  const border = createBorder([[0, 0, 1000]]);
  const marker = createMarker({ border, groundAt, inHouse: never, onStreet: never, ...more });
  const [line, posts] = marker.group.children as [Mesh, InstancedMesh];
  /** The corners of the triangles that are drawn. */
  const corners = () => {
    const { index, drawRange, attributes } = line.geometry;
    return Array.from({ length: drawRange.count }, (_, i) =>
      new Vector3().fromBufferAttribute(attributes.position as never, index?.getX(i) ?? 0),
    );
  };
  const places = () =>
    Array.from({ length: posts.count }, (_, i) => {
      const matrix = new Matrix4();
      posts.getMatrixAt(i, matrix);
      return new Vector3().setFromMatrixPosition(matrix);
    });
  return { ...marker, marker, line, posts, corners, places };
}

describe("near the player", () => {
  it("shows the line on the ground, 1.2 m wide, with a post every 6 m", () => {
    const { marker, group, corners, places } = setup();
    expect([group.visible, marker.posts, group.children.length]).toEqual([false, 0, 2]);
    marker.show(0, 960);
    expect(group.visible).toBe(true);
    const drawn = corners();
    expect(drawn.length).toBeGreaterThan(6 * 340);
    for (const { x, y, z } of drawn) {
      expect(y).toBeCloseTo(500 + x / 10 + 0.04, 3);
      expect(Math.abs(Math.hypot(x, z) - 995)).toBeCloseTo(0.6, 2);
      expect(Math.hypot(x, z - 960)).toBeLessThan(SHOWS + 1);
    }
    expect(marker.posts).toBe(places().length);
    expect(marker.posts).toBeGreaterThan(55);
    for (const { x, y, z } of places()) {
      expect(Math.hypot(x, z)).toBeCloseTo(995, 2);
      expect(y).toBeLessThanOrEqual(500 + x / 10);
    }
  });

  it("faces up, so it is seen from above", () => {
    const { marker, corners } = setup();
    marker.show(0, 960);
    const [a, b, c] = corners() as [Vector3, Vector3, Vector3];
    expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
  });

  it("moves on every 10 m, asks for each piece of the ground once, and goes away inside", () => {
    const { marker, group, line } = setup();
    marker.show(0, 960);
    const asked = groundAt.mock.calls.length;
    const { drawRange } = line.geometry;
    marker.show(0, 951);
    expect(line.geometry.drawRange).toBe(drawRange);
    marker.show(0, 949);
    expect(groundAt.mock.calls.length).toBe(asked);
    marker.show(0, 0);
    expect([group.visible, marker.posts]).toEqual([false, 0]);
  });
});

describe("what stands there", () => {
  it("is not drawn over: no line in a house, and no post on a street", () => {
    const inHouse = (x: number) => x > 10 && x < 30;
    const onStreet = (x: number) => x > -30 && x < -10;
    const { marker, corners, places } = setup({ inHouse, onStreet });
    marker.show(0, 960);
    const inside = corners().filter(({ x }) => x > 11 && x < 29);
    expect(inside).toEqual([]);
    expect(corners().some(({ x }) => x > 40)).toBe(true);
    expect(corners().some(({ x }) => x > -30 && x < -10)).toBe(true);
    expect(places().filter(({ x }) => (x > 10 && x < 30) || (x > -30 && x < -10))).toEqual([]);
  });

  it("never writes past its meshes, and joins no two pieces", () => {
    const at = (x: number, z: number) => ({ x, z, outX: 0, outZ: 1 });
    const piece = (z: number, count: number) =>
      Array.from({ length: count }, (_, i) => at(i / 10, z));
    const two = setup({ border: { line: [piece(0, 3), piece(20, 3)] } });
    two.marker.show(0, 0);
    expect(two.corners()).toHaveLength(24);
    const many = setup({ border: { line: [piece(0, MOST_POINTS + 500)] } });
    many.marker.show(0, 0);
    expect(many.corners()).toHaveLength(6 * (MOST_POINTS - 1));
    expect(many.marker.posts).toBe(MOST_POSTS);
  });
});
