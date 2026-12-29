// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: the bodies of the menu's vehicles with fewer triangles for the traffic.
import { BoxGeometry, SphereGeometry, type BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { joined, reduce, shaded, type Form } from "../../../src/cars/simplify";
import { allAtOnce } from "../../../src/guard/steps";

/** The loose corners of a geometry, all with one look, or with that of `lookOf`. */
function formOf(geometry: BufferGeometry, lookOf: (corner: number) => number = () => 0): Form {
  const loose = geometry.index ? geometry.toNonIndexed() : geometry;
  const { array, count } = loose.getAttribute("position");
  return allAtOnce(
    joined(
      array,
      Array.from({ length: count }, (_, i) => lookOf(i)),
    ),
  );
}
const pointOf = ({ points }: Pick<Form, "points">, i: number) => points.slice(3 * i, 3 * i + 3);
const keysOf = (form: Form) =>
  new Set(
    form.triangles.map((point) =>
      pointOf(form, point)
        .map((v) => v.toFixed(6))
        .join(),
    ),
  );
/** The area of all triangles, and the volume that they close. */
function sizes(form: Form) {
  let [area, volume] = [0, 0];
  for (let i = 0; i < form.triangles.length; i += 3) {
    const [a, b, c] = form.triangles.slice(i, i + 3).map((point) => pointOf(form, point)) as [
      number[],
      number[],
      number[],
    ];
    const at = (p: number[], axis: number) => p[axis] as number;
    const [u, v] = [b, c].map((p) => [0, 1, 2].map((k) => at(p, k) - at(a, k))) as [
      number[],
      number[],
    ];
    const cross = [0, 1, 2].map(
      (k) => at(u, (k + 1) % 3) * at(v, (k + 2) % 3) - at(u, (k + 2) % 3) * at(v, (k + 1) % 3),
    );
    area += Math.hypot(...cross) / 2;
    volume += cross.reduce((sum, value, k) => sum + value * at(a, k), 0) / 6;
  }
  return { area, volume };
}
/** A flat field of so many squares each way, 1 m wide in all. */
function field(squares: number): Form {
  const corners: number[] = [];
  for (let x = 0; x < squares; x++)
    for (let z = 0; z < squares; z++)
      for (const [dx, dz] of [
        [0, 0],
        [0, 1],
        [1, 1],
        [0, 0],
        [1, 1],
        [1, 0],
      ] as const)
        corners.push((x + dx) / squares, 0, (z + dz) / squares);
  return allAtOnce(joined(corners, new Uint8Array(corners.length / 3)));
}

describe("the corners of a model as one form", () => {
  it("are one point where they meet, and two where their looks differ", () => {
    const quad = [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1.00001, 0, 0, 1];
    const one = allAtOnce(joined(quad, [0, 0, 0, 0, 0, 0]));
    expect(one.looks).toEqual([0, 0, 0, 0]);
    expect(one.triangles).toEqual([0, 1, 2, 0, 2, 3]);
    expect(pointOf(one, 2)).toEqual([1, 0, 1]);
    const two = allAtOnce(joined(quad, [0, 0, 0, 4, 4, 4]));
    expect(two.looks).toEqual([0, 0, 0, 4, 4, 4]);
    expect(two.triangles).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("lose the triangles that are only a line", () => {
    const [a, b, c] = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ] as const;
    const corners = [a, b, c, a, a, b, a, b, b, b, a, b].flat();
    expect(allAtOnce(joined(corners, new Uint8Array(12))).triangles).toEqual([0, 1, 2]);
  });
});

describe("a form with fewer triangles", () => {
  it("keeps a flat field and its outline with two triangles", () => {
    const whole = field(8);
    expect(whole.triangles).toHaveLength(3 * 128);
    const small = allAtOnce(reduce(whole, 2));
    expect(small.triangles).toHaveLength(6);
    expect(sizes(small).area).toBeCloseTo(1, 9);
    expect([...keysOf(small)].toSorted()).toEqual(
      [
        [0, 0],
        [0, 1],
        [1, 0],
        [1, 1],
      ].map(([x, z]) => `${x}.000000,0.000000,${z}.000000`),
    );
  });

  it("keeps a box as it is, down to its twelve triangles", () => {
    const small = allAtOnce(reduce(formOf(new BoxGeometry(2, 1, 4, 6, 6, 6)), 12));
    expect(small.triangles).toHaveLength(36);
    expect(sizes(small).volume).toBeCloseTo(8, 9);
    expect(sizes(small).area).toBeCloseTo(28, 9);
  });

  it("moves points only onto others, and a ball stays round", () => {
    const ball = formOf(new SphereGeometry(1, 40, 24));
    const small = allAtOnce(reduce(ball, 300));
    expect(small.triangles.length / 3).toBeLessThanOrEqual(300);
    expect(small.triangles.length / 3).toBeGreaterThan(290);
    const known = keysOf(ball);
    expect([...keysOf(small)].every((key) => known.has(key))).toBe(true);
    expect(sizes(small).volume).toBeGreaterThan(0.93 * sizes(ball).volume);
  });

  it("changes nothing that has few enough, and ends when there is nothing left", () => {
    const few = field(2);
    expect(allAtOnce(reduce(few, 8)).triangles).toEqual(few.triangles);
    // Nobody can want fewer than none: it does not run for ever.
    const ball = formOf(new SphereGeometry(1, 10, 6));
    expect(allAtOnce(reduce(ball, -1)).triangles).toEqual([]);
    // A triangle without an area counts as nothing.
    const line = { points: [0, 0, 0, 1, 0, 0, 3, 0, 0], looks: [0, 0, 0], triangles: [0, 1, 2] };
    expect(allAtOnce(reduce(line, 0)).triangles).toEqual([]);
  });

  it("keeps the points of a dear look longer than the others", () => {
    // Two balls of the same size: a lamp and something else.
    const two = [
      new SphereGeometry(0.2, 16, 12),
      new SphereGeometry(0.2, 16, 12).translate(2, 0, 0),
    ];
    const loose = two.map((ball) => Array.from(ball.toNonIndexed().getAttribute("position").array));
    const looks = loose.flatMap((ball, look) => new Array<number>(ball.length / 3).fill(look));
    const form = allAtOnce(joined(loose.flat(), looks));
    const count = (weightOf?: (look: number) => number) => {
      const { triangles, looks } = allAtOnce(reduce(form, 200, weightOf));
      return triangles.filter((point) => looks[point] === 1).length / 3;
    };
    expect(Math.abs(count() - 100)).toBeLessThan(20);
    expect(count((look) => (look === 1 ? 60 : 1))).toBeGreaterThan(150);
  });

  it("is made in many short steps", () => {
    let steps = 0;
    const work = reduce(formOf(new SphereGeometry(1, 60, 40)), 500);
    while (!work.next().done) steps += 1;
    expect(steps).toBeGreaterThan(15);
  });
});

describe("the normals of a form", () => {
  it("are sharp at the edges of a box and round on a ball", () => {
    const box = allAtOnce(shaded(formOf(new BoxGeometry(1, 1, 1))));
    // Three at each of the eight corners.
    expect(box.looks).toHaveLength(24);
    expect(box.index).toHaveLength(36);
    for (let i = 0; i < 72; i += 3)
      expect(
        box.normals
          .slice(i, i + 3)
          .map(Math.abs)
          .toSorted(),
      ).toEqual([0, 0, 1]);

    const ball = formOf(new SphereGeometry(2, 32, 20));
    const round = allAtOnce(shaded(ball));
    expect(round.looks).toHaveLength(ball.looks.length);
    for (let i = 0; i < round.positions.length; i += 3) {
      const outwards = round.positions
        .slice(i, i + 3)
        .reduce((sum, value, axis) => sum + (value * (round.normals[i + axis] as number)) / 2, 0);
      expect(outwards).toBeGreaterThan(0.99);
    }
  });

  it("are none, but numbers, at a point without an area", () => {
    const flat = { points: [0, 0, 0, 1, 0, 0, 2, 0, 0], looks: [0, 0, 0], triangles: [0, 1, 2] };
    expect(allAtOnce(shaded(flat)).normals).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
