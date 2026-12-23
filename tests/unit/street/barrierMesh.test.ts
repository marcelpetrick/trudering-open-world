// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: a torn fence or hedge is drawn in the same mesh, with spare boxes for its rests.
import { Mesh, type BufferAttribute } from "three";
import { expect, it } from "vitest";
import { createStreetLife, parseStreetLife } from "../../../src/street";
import { fakeCanvas } from "./fakeCanvas";

const street = parseStreetLife({
  hedges: [
    {
      p: [
        [0, 0],
        [10, 0],
      ],
      h: 1.2,
    },
  ],
  fences: [
    {
      p: [
        [0, 20],
        [0, 30],
        [5, 30],
      ],
      h: 1,
    },
  ],
  signs: [[-5, 0, 0, "205"]],
});

function setup() {
  const life = createStreetLife(street, { terrain: () => 0 }, fakeCanvas());
  const { geometry } = life.group.getObjectByName("Street furniture") as Mesh;
  const position = geometry.getAttribute("position") as BufferAttribute;
  const index = geometry.getIndex() as BufferAttribute;
  /** The boxes drawn now: x and z range of every 30 indices behind the sign pole. */
  const boxes = () => {
    const { count } = geometry.drawRange;
    const found: number[][] = [];
    for (let first = 8 * 3; first < count; first += 30) {
      const corners = Array.from({ length: 30 }, (_, i) => index.getX(first + i));
      const range = (get: (vertex: number) => number) => {
        const values = corners.map((vertex) => +get(vertex).toFixed(4) + 0);
        return [Math.min(...values), Math.max(...values)];
      };
      found.push([...range((i) => position.getX(i)), ...range((i) => position.getZ(i))]);
    }
    return found;
  };
  return { life, geometry, position, boxes };
}

const HEDGE = [0, 10, -0.4, 0.4];
const FENCE = [-0.025, 0.025, 20, 30];
const CORNER = [0, 5, 29.975, 30.025];

it("draws one box per piece and none of the spare ones", () => {
  const { life, geometry, boxes } = setup();
  expect(boxes()).toEqual([HEDGE, FENCE, CORNER]);
  // The hedge and the first fence have room for four cuts, the second fence for two.
  expect((geometry.getIndex()?.count ?? 0) - geometry.drawRange.count).toBe(10 * 30);
  const drawn = life.group.children.reduce(
    (sum, child) => sum + (child instanceof Mesh ? 1 : 0),
    0,
  );
  expect(drawn).toBe(life.drawCalls);
});

it("shows only what stands, adds no mesh and uploads only the boxes it wrote", () => {
  const { life, geometry, position, boxes } = setup();
  const before = life.group.children.length;
  position.clearUpdateRanges();
  life.setBarrier(0, [
    [0, 4],
    [6.4, 10],
  ]);
  expect(boxes()).toEqual([[0, 4, -0.4, 0.4], FENCE, CORNER, [6.4, 10, -0.4, 0.4]]);
  expect(position.updateRanges.map(({ count }) => count)).toEqual([60, 60]);
  const colour = geometry.getAttribute("color");
  const last = geometry.drawRange.count - 1;
  const spare = geometry.getIndex()?.getX(last) ?? 0;
  // The spare box looks like the piece whose rest it shows; the box of the pole has no pattern.
  const at = (i: number) => [colour.getX(i), colour.getY(i), colour.getZ(i)];
  expect(at(spare)).toEqual(at(18));
  const pattern = geometry.getAttribute("barrier");
  expect([pattern.getX(0), pattern.getX(18), pattern.getX(spare)]).toEqual([0, 4, 5]);
  life.setBarrier(1, [[2, 10]]);
  expect(boxes()[1]).toEqual([-0.025, 0.025, 22, 30]);
  expect(life.group.children).toHaveLength(before);
});

it("shrinks a piece that is gone to a point and uses its spare box again", () => {
  const { life, geometry, boxes } = setup();
  life.setBarrier(0, [
    [0, 4],
    [6.4, 10],
  ]);
  const { count } = geometry.drawRange;
  life.setBarrier(0, []);
  expect(boxes()).toEqual([[0, 0, 0, 0], FENCE, CORNER, [0, 0, 0, 0]]);
  life.setBarrier(1, [
    [0, 3],
    [5, 10],
  ]);
  expect(boxes()).toEqual([[0, 0, 0, 0], [-0.025, 0.025, 20, 23], CORNER, [-0.025, 0.025, 25, 30]]);
  expect(geometry.drawRange.count).toBe(count);
});

it("a sign that moves in the same frame is uploaded too", () => {
  const { life, position } = setup();
  position.clearUpdateRanges();
  life.setBarrier(0, [[0, 4]]);
  life.setPostPose("sign", 0, life.group.matrix.clone().makeTranslation(0, 0, 1), false);
  expect(position.updateRanges).toContainEqual({ start: 0, count: 30 });
});
