// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
  CORNER_RADIUS,
  PLATE_THICKNESS,
  plateGeometry,
  plateOutline,
} from "../../../src/signs/geometry";

const size: readonly number[] = [0.8, 0.18];
const at = (anchor: readonly number[], offset: readonly number[]) =>
  [0, 1].map((axis) => (anchor[axis] ?? NaN) * (size[axis] ?? NaN) + (offset[axis] ?? NaN));

describe("street-sign plate outline", () => {
  const outline = plateOutline();

  it("has 4 rounded corners of 5 points, counter-clockwise from the lower right", () => {
    expect(outline).toHaveLength(20);
    expect(outline.map(({ anchor }) => anchor.join())).toEqual(
      ["0.5,-0.5", "0.5,0.5", "-0.5,0.5", "-0.5,-0.5"].flatMap((corner) =>
        Array<string>(5).fill(corner),
      ),
    );
    const [first] = outline;
    expect(at(first?.anchor ?? [], first?.offset ?? []).map((v) => v + 0)).toEqual([
      0.4 - CORNER_RADIUS,
      -0.09,
    ]);
  });

  it("fills the plate size exactly, with each corner point on its 25 mm arc", () => {
    const points = outline.map(({ anchor, offset }) => at(anchor, offset));
    const xs = points.map(([x]) => x ?? NaN);
    const ys = points.map(([, y]) => y ?? NaN);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([-0.4, 0.4]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([-0.09, 0.09]);
    for (const { anchor, offset, normal } of outline) {
      const [x = NaN, y = NaN] = at(anchor, offset);
      const centre = at(
        anchor,
        [0, 1].map((axis) => -Math.sign(anchor[axis] ?? NaN) * CORNER_RADIUS),
      );
      expect(Math.hypot(x - (centre[0] ?? NaN), y - (centre[1] ?? NaN))).toBeCloseTo(
        CORNER_RADIUS,
        12,
      );
      expect(Math.hypot(...normal)).toBeCloseTo(1, 12);
    }
  });
});

describe("street-sign plate geometry", () => {
  const geometry = plateGeometry();
  const read = (name: string) => {
    const attribute = geometry.getAttribute(name);
    return Array.from({ length: attribute.count }, (_, i) =>
      Array.from({ length: attribute.itemSize }, (__, k) => attribute.getComponent(i, k)),
    );
  };
  const positions = read("position");
  const normals = read("normal");
  const anchors = read("plateAnchor");
  const parts = read("platePart").map(([part]) => part);
  const placed = positions.map(([x = NaN, y = NaN, z = NaN], i) => {
    const [px = NaN, py = NaN] = at(anchors[i] ?? [], [x, y]);
    return new Vector3(px, py, z);
  });

  it("has a front and a back face of 21 points each and a 40-point edge", () => {
    expect(parts.filter((part) => part === 0)).toHaveLength(21);
    expect(parts.filter((part) => part === 1)).toHaveLength(21);
    expect(parts.filter((part) => part === 2)).toHaveLength(40);
    expect(geometry.getIndex()?.count).toBe(240);
    expect(geometry.getAttribute("uv").count).toBe(82);
  });

  it("is 2 cm thick, with the front at +z and the back at -z", () => {
    const depth = (part: number) =>
      new Set(positions.filter((_, i) => parts[i] === part).map(([, , z]) => z));
    // Positions are 32-bit floats.
    const half = Math.fround(PLATE_THICKNESS / 2);
    expect(depth(0)).toEqual(new Set([half]));
    expect(depth(1)).toEqual(new Set([-half]));
    expect(depth(2)).toEqual(new Set([half, -half]));
    expect(new Set(normals.filter((_, i) => parts[i] === 0).map((n) => n.join()))).toEqual(
      new Set(["0,0,1"]),
    );
    expect(new Set(normals.filter((_, i) => parts[i] === 1).map((n) => n.join()))).toEqual(
      new Set(["0,0,-1"]),
    );
  });

  it("winds every triangle to face along its vertex normals", () => {
    const index = Array.from(geometry.getIndex()?.array ?? []);
    for (let t = 0; t < index.length; t += 3) {
      const [a = new Vector3(), b = a, c = a] = index.slice(t, t + 3).map((i) => placed[i]);
      const face = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
      const normal = new Vector3(...(normals[index[t] ?? 0] ?? []));
      expect(face.dot(normal)).toBeGreaterThan(0);
    }
  });
});
