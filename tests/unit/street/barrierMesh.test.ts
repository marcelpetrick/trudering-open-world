// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: a torn fence or hedge is drawn in the same mesh, with spare boxes for its rests.
// REQ-073: only the squares in view are drawn.
import { Mesh, PerspectiveCamera, type BatchedMesh, type BufferAttribute } from "three";
import { expect, it } from "vitest";
import { createStreetLife, parseStreetLife } from "../../../src/street";
import { fakeCanvas } from "./fakeCanvas";

/** Sees the whole street from above. */
const above = new PerspectiveCamera(60, 1, 0.1, 5000);
above.position.set(0, 1000, 0);
above.lookAt(0, 0, 0);
above.updateMatrixWorld();

/** The parts of the index that a picture draws: the first value and the number of values. */
function drawnParts(mesh: Mesh, camera = above): [number, number][] {
  mesh.onBeforeRender(
    null as never,
    null as never,
    camera,
    null as never,
    null as never,
    null as never,
  );
  const batch = mesh as unknown as {
    _multiDrawStarts: Int32Array;
    _multiDrawCounts: Int32Array;
    _multiDrawCount: number;
  };
  const bytes = (mesh.geometry.index as BufferAttribute).array.BYTES_PER_ELEMENT;
  return Array.from({ length: batch._multiDrawCount }, (_, i) => [
    (batch._multiDrawStarts[i] as number) / bytes,
    batch._multiDrawCounts[i] as number,
  ]);
}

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
  const mesh = life.group.getObjectByName("Street furniture") as Mesh;
  const { geometry } = mesh;
  const position = geometry.getAttribute("position") as BufferAttribute;
  const index = geometry.getIndex() as BufferAttribute;
  /** The first values of the boxes drawn now, 30 values each, in the order of the index. */
  const drawnBoxes = () =>
    drawnParts(mesh)
      .flatMap(([start, count]) => Array.from({ length: count }, (_, i) => start + i))
      .sort((a, b) => a - b)
      // The pole of the sign comes first.
      .slice(8 * 3)
      .filter((_, i) => i % 30 === 0);
  /** The x and z range of each box that is drawn now. */
  const boxes = () => {
    const found: number[][] = [];
    for (const first of drawnBoxes()) {
      const corners = Array.from({ length: 30 }, (_, i) => index.getX(first + i));
      const range = (get: (vertex: number) => number) => {
        const values = corners.map((vertex) => +get(vertex).toFixed(4) + 0);
        return [Math.min(...values), Math.max(...values)];
      };
      found.push([...range((i) => position.getX(i)), ...range((i) => position.getZ(i))]);
    }
    return found;
  };
  return { life, mesh, geometry, position, boxes, drawnBoxes };
}

const HEDGE = [0, 10, -0.4, 0.4];
const FENCE = [-0.025, 0.025, 20, 30];
const CORNER = [0, 5, 29.975, 30.025];

it("draws one box per piece and none of the spare ones", () => {
  const { life, geometry, boxes } = setup();
  expect(boxes()).toEqual([HEDGE, FENCE, CORNER]);
  // The hedge and the first fence have room for four cuts, the second fence for two.
  expect((geometry.getIndex()?.count ?? 0) - (8 * 3 + 3 * 30)).toBe(10 * 30);
  const drawn = life.group.children.reduce(
    (sum, child) => sum + (child instanceof Mesh ? 1 : 0),
    0,
  );
  expect(drawn).toBe(life.drawCalls);
});

it("shows only what stands, adds no mesh and uploads only the boxes it wrote", () => {
  const { life, geometry, position, boxes, drawnBoxes } = setup();
  const before = life.group.children.length;
  position.clearUpdateRanges();
  life.setBarrier(0, [
    [0, 4],
    [6.4, 10],
  ]);
  expect(boxes()).toEqual([[0, 4, -0.4, 0.4], FENCE, CORNER, [6.4, 10, -0.4, 0.4]]);
  expect(position.updateRanges.map(({ count }) => count)).toEqual([60, 60]);
  const colour = geometry.getAttribute("color");
  const spare = geometry.getIndex()?.getX((drawnBoxes()[3] as number) + 29) ?? 0;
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
  const { life, boxes, drawnBoxes } = setup();
  life.setBarrier(0, [
    [0, 4],
    [6.4, 10],
  ]);
  const { length } = drawnBoxes();
  life.setBarrier(0, []);
  expect(boxes()).toEqual([[0, 0, 0, 0], FENCE, CORNER, [0, 0, 0, 0]]);
  life.setBarrier(1, [
    [0, 3],
    [5, 10],
  ]);
  expect(boxes()).toEqual([[0, 0, 0, 0], [-0.025, 0.025, 20, 23], CORNER, [-0.025, 0.025, 25, 30]]);
  expect(drawnBoxes()).toHaveLength(length);
  // A repair puts the whole piece back into its own box and empties the spare one.
  life.setBarrier(1, [[0, 10]]);
  expect(boxes()).toEqual([[0, 0, 0, 0], FENCE, CORNER, [0, 0, 20, 20]]);
});

it("a sign that moves in the same frame is uploaded too", () => {
  const { life, position } = setup();
  position.clearUpdateRanges();
  life.setBarrier(0, [[0, 4]]);
  life.setPostPose("sign", 0, life.group.matrix.clone().makeTranslation(0, 0, 1), false);
  expect(position.updateRanges).toContainEqual({ start: 0, count: 30 });
});

/** A hedge near the origin, one 800 m to the east, and one of 120 m between them. */
const row = parseStreetLife({
  hedges: [
    {
      p: [
        [2, 0],
        [12, 0],
      ],
      h: 1,
    },
    {
      p: [
        [800, 0],
        [810, 0],
      ],
      h: 1,
    },
    {
      p: [
        [200, 0],
        [320, 0],
      ],
      h: 1,
    },
    {
      p: [
        [14, 0],
        [24, 0],
      ],
      h: 1,
    },
  ],
  signs: [[-5, 0, 0, "205"]],
});

it("leaves out the squares that the camera does not see, but no sign and no spare box", () => {
  const life = createStreetLife(row, { terrain: () => 0 }, fakeCanvas());
  const mesh = life.group.getObjectByName("Street furniture") as Mesh;
  const look = (x: number, toX: number) => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 5000);
    camera.position.set(x, 2, 0);
    camera.lookAt(toX, 2, 0);
    camera.updateMatrixWorld();
    return drawnParts(mesh, camera).map(([, count]) => count);
  };
  // Eastwards: the sign, then the squares from near to far. The first holds two hedges.
  expect(look(0, 1)).toEqual([24, 60, 30, 30]);
  expect(look(0, -1)).toEqual([24]);
  // A long hedge is whole in the square of its start, and is drawn from every place beside it.
  expect(look(204, 200)).toEqual([24, 30, 60]);
  expect(look(316, 320)).toEqual([24, 30, 30]);
  // The rest of a torn hedge stands in a spare box, which is drawn in every picture.
  life.setBarrier(1, [
    [0, 3],
    [6, 10],
  ]);
  expect(look(0, -1).sort((a, b) => a - b)).toEqual([24, 30]);
  expect((mesh as unknown as BatchedMesh).isBatchedMesh).toBe(true);
});

it("a torn piece stays inside the box of its square", () => {
  const slope = (x: number) => x / 10;
  const life = createStreetLife(row, { terrain: slope }, fakeCanvas());
  const { geometry } = life.group.getObjectByName("Street furniture") as Mesh;
  const position = geometry.getAttribute("position") as BufferAttribute;
  // The third hedge: 120 m long. The first and the fourth share a square, so its box is the last one.
  const first = position.count - (4 + 4 + 48 + 4) * 20 - 20;
  const span = (get: (vertex: number) => number) => {
    const values = Array.from({ length: 20 }, (_, i) => get(first + i));
    return [Math.min(...values), Math.max(...values)] as const;
  };
  const whole = [
    span((i) => position.getX(i)),
    span((i) => position.getY(i)),
    span((i) => position.getZ(i)),
  ];
  expect(whole[0]?.map((x) => +x.toFixed(3))).toEqual([200, 320]);
  for (const stretch of [
    [0, 50],
    [40, 80],
    [118, 120],
  ] as const) {
    life.setBarrier(2, [stretch]);
    [
      span((i) => position.getX(i)),
      span((i) => position.getY(i)),
      span((i) => position.getZ(i)),
    ].forEach(([low, high], axis) => {
      expect(low).toBeGreaterThanOrEqual(whole[axis]?.[0] as number);
      expect(high).toBeLessThanOrEqual(whole[axis]?.[1] as number);
    });
  }
});
