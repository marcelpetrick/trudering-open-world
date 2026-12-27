// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096, REQ-097: the way out of a box and a pole, also when they stand at an angle.
import { expect, it } from "vitest";
import { besideBox, besidePole, fromUpright } from "../../../src/throws/shapes";

const rounded = (shape: object) =>
  Object.values(shape).map((value: number) => Math.round(value * 1000) / 1000 + 0);

it("finds the nearest side or corner of a turned box", () => {
  // Its length runs along +x: 2 m to each end, 1 m to each side.
  const box = { x: 10, z: 20, along: [1, 0], halfLength: 2, halfWidth: 1 } as const;
  const at = (x: number, z: number) => rounded(besideBox(box, 10 + x, 20 + z));
  expect(at(3, 0)).toEqual([1, 1, 0]);
  expect(at(-3, 0)).toEqual([1, -1, 0]);
  expect(at(0, 1.5)).toEqual([0.5, 0, 1]);
  expect(at(0, -1.5)).toEqual([0.5, 0, -1]);
  expect(at(5, 5)).toEqual([5, 0.6, 0.8]);
  expect(at(1.9, 0.5)).toEqual([-0.1, 1, 0]);
  const diagonal = { ...box, along: [Math.SQRT1_2, Math.SQRT1_2] as const };
  expect(rounded(besideBox(diagonal, 10 + 2.121, 20 + 2.121))).toEqual([1, 0.707, 0.707]);
});

it("finds the way out of a pole, also from its middle", () => {
  expect(rounded(besidePole(0, -0.5, 0.1))).toEqual([0.4, 0, -1]);
  expect(rounded(besidePole(0, 0, 0.1))).toEqual([-0.1, 1, 0]);
});

it("adds the top: beside, above, over the edge and inside", () => {
  const side = (out: number) => ({ out, hx: 1, hz: 0 });
  expect(rounded(fromUpright(side(0.3), -1))).toEqual([0.3, 1, 0, 0]);
  expect(rounded(fromUpright(side(-1), 0.2))).toEqual([0.2, 0, 1, 0]);
  expect(rounded(fromUpright(side(0.3), 0.4))).toEqual([0.5, 0.6, 0.8, 0]);
  expect(rounded(fromUpright(side(-0.5), -0.1))).toEqual([-0.1, 0, 1, 0]);
  expect(rounded(fromUpright(side(-0.1), -0.5))).toEqual([-0.1, 1, 0, 0]);
});
