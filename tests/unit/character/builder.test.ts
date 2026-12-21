// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { FigureBuilder, tangentAt, type Ring } from "../../../src/character/builder";

const ring: Ring = { c: [0, 0, 0], a: 1, front: 2, bones: [0, 0, 0] };

it("uses the downward tangent when three ring centres coincide", () => {
  expect(tangentAt([ring, ring, ring], 1)).toEqual([0, -1, 0]);
  expect(tangentAt([ring, ring, { ...ring, c: [0, 0, 2] }], 1)).toEqual([0, 0, 1]);
});

it("uses the front depth on the back of a ring unless a back depth is given", () => {
  const builder = new FigureBuilder();
  builder.tube([ring, { ...ring, c: [0, -2, 0], back: 3 }], {
    sides: 4,
    axisA: [1, 0, 0],
    axisB: [0, 0, 1],
    color: () => [1, 1, 1],
  });
  const position = builder.build().getAttribute("position");
  expect(position.count).toBe(8);
  expect([position.getZ(0), position.getZ(2), position.getZ(4), position.getZ(6)]).toEqual([
    2, -2, 2, -3,
  ]);
});
