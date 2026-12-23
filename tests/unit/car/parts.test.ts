// SPDX-License-Identifier: GPL-3.0-or-later
import { BoxGeometry, Vector3, type BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { block, bothSides, merged, pipe, plate } from "../../../src/car/parts";

const sizeOf = (geometry: BufferGeometry) => {
  geometry.computeBoundingBox();
  return geometry.boundingBox?.getSize(new Vector3()).toArray() ?? [];
};

describe("the building blocks of the vehicles (REQ-058)", () => {
  it("mirrors a part to the other side", () => {
    expect(bothSides([[1, 2, 3]])).toEqual([[[1, 2, 3]], [[-1, 2, 3]]]);
  });

  it("bends a pipe inside its corner, and keeps both ends", () => {
    const straight = pipe(
      [
        [0, 0, 0],
        [0, 0, 2],
      ],
      0.1,
    );
    expect(sizeOf(straight)[2]).toBeCloseTo(2, 6);
    const bent = pipe(
      [
        [0, 0, 0],
        [1, 0, 0],
        [1, 0, 1],
      ],
      0.02,
      0.2,
    );
    const position = bent.getAttribute("position");
    const corner = new Vector3(1, 0, 0);
    let nearest = Infinity;
    for (let i = 0; i < position.count; i++)
      nearest = Math.min(
        nearest,
        new Vector3().fromBufferAttribute(position, i).distanceTo(corner),
      );
    // The bend cuts the corner by a few centimetres.
    expect(nearest).toBeGreaterThan(0.03);
    expect(nearest).toBeLessThan(0.12);
    expect(sizeOf(bent)[2]).toBeCloseTo(1.02, 2);
  });

  it("makes a closed plate around its points and a box at its place", () => {
    const wedge = plate([
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]);
    expect(wedge.getAttribute("position").count).toBe(12);
    const box = block([1, 2, 3], [10, 0, 0]);
    expect(sizeOf(box)).toEqual([1, 2, 3]);
    expect(box.boundingBox?.min.x).toBe(9.5);
  });

  it("merges parts without textures, and colours each vertex on demand", () => {
    const parts = [
      new BoxGeometry(1, 1, 1),
      plate(
        bothSides([
          [1, 0, 0],
          [0.5, 1, 0],
          [1, 0, 1],
        ]).flat(),
      ),
    ];
    const plain = merged(parts);
    expect(Object.keys(plain.attributes).sort()).toEqual(["normal", "position"]);
    const shaded = merged(parts, (point, _normal, colour) => {
      if (point.y > 0.9) colour.setRGB(0.5, 0.25, 0);
    });
    const colour = shaded.getAttribute("color");
    const position = shaded.getAttribute("position");
    expect(colour.count).toBe(position.count);
    for (let i = 0; i < position.count; i++)
      expect([colour.getX(i), colour.getY(i)]).toEqual(
        position.getY(i) > 0.9 ? [0.5, 0.25] : [1, 1],
      );
    // The parts themselves stay as they were.
    expect(parts[0]?.getAttribute("uv")).toBeDefined();
  });
});
