// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-077: the meshes of the body types: closed, right way out, and in their outline.
import { describe, expect, it } from "vitest";
import { CAR_DESIGNS, type CarDesign } from "../../../src/cars/carDesigns";
import { LEVEL_COUNT, carForm } from "../../../src/cars/carForms";
import { FINISH, PIECE, SMOOTH, type CarForm } from "../../../src/cars/carMold";
import { hubOf } from "../../../src/cars/carParts";
import { CAR_SHAPES } from "../../../src/cars/carShapes";

const LEVELS = Array.from({ length: LEVEL_COUNT }, (_, level) => level);
const every = CAR_SHAPES.flatMap((shape, variant) =>
  LEVELS.map((level) => ({ name: shape.name, level, variant, shape })),
);

type Point = [number, number, number];
const point = (values: Float32Array, i: number) =>
  Array.from(values.subarray(3 * i, 3 * i + 3)) as Point;

/** The triangles whose corners all pass, as vertex numbers. */
function triangles({ index }: CarForm, keep: (vertex: number) => boolean) {
  const found: Point[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const corners = Array.from(index.subarray(t, t + 3)) as Point;
    if (corners.every(keep)) found.push(corners);
  }
  return found;
}

describe("REQ-077 meshes of the traffic cars", () => {
  it.each(LEVELS)("have the same triangles, pieces and panes in all types at level %i", (level) => {
    const first = carForm(0, level);
    CAR_SHAPES.forEach((_, variant) => {
      const form = carForm(variant, level);
      expect(form.index).toEqual(first.index);
      expect(form.pieces).toEqual(first.pieces);
      expect(form.panes).toEqual(first.panes);
      expect(form.glassFrom).toBe(first.glassFrom);
      expect(form.positions.every(Number.isFinite)).toBe(true);
    });
  });

  it("have fewer triangles the farther away they are", () => {
    const counts = LEVELS.map((level) => carForm(0, level).index.length / 3);
    expect(counts).toEqual([7530, 1442]);
  });

  it.each(every)("the shell of the $name at level $level has no hole", ({ variant, level }) => {
    const form = carForm(variant, level);
    // The first smooth surface: flanks, nose, tail, bonnet, housings and floor.
    const shell = triangles(
      form,
      (i) => form.groups[i] === SMOOTH.body || form.groups[i] === SMOOTH.housing,
    );
    const names = new Map<string, number>();
    const weld = (i: number) => {
      const key = point(form.positions, i)
        .map((value) => Math.round(value * 1e4))
        .join();
      const id = names.get(key) ?? names.size;
      names.set(key, id);
      return id;
    };
    const edges = new Map<string, number>();
    for (const corners of shell) {
      const [a, b, c] = corners.map(weld) as Point;
      if (a === b || b === c || a === c) continue;
      for (const [from, to] of [
        [a, b],
        [b, c],
        [c, a],
      ] as const) {
        const [key, turn] = from < to ? [`${from},${to}`, 1] : [`${to},${from}`, -1];
        edges.set(key, (edges.get(key) ?? 0) + turn);
      }
    }
    expect(edges.size).toBeGreaterThan(50);
    // Each edge is used once in each direction, so nothing is open or turned round.
    expect([...edges.values()].filter((sum) => sum !== 0)).toEqual([]);
  });

  /** The normal of a triangle, as long as twice its area. */
  function facing(form: CarForm, corners: Point): Point {
    const [a, b, c] = corners.map((i) => point(form.positions, i)) as [Point, Point, Point];
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  }
  const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  it.each(every)("the surfaces of the $name at level $level look outwards", (type) => {
    const form = carForm(type.variant, type.level);
    const { width, height, length } = type.shape;
    /** The faces between the two halves of a part are inside it. */
    const onMiddle = (i: number) => form.positions[3 * i] === 0;
    // The room inside a closed surface is positive when its triangles look out.
    const shell = triangles(
      form,
      (i) => form.groups[i] === SMOOTH.body || form.groups[i] === SMOOTH.housing,
    );
    const room = shell.reduce(
      (sum, corners) => sum + dot(facing(form, corners), point(form.positions, corners[0])) / 6,
      0,
    );
    // The box of a box van stands on the shell and is no part of it (REQ-103).
    expect(room).toBeGreaterThan(0.1 * width * Math.min(height, 1.9) * length);
    expect(room).toBeLessThan(0.8 * width * height * length);
    // The normals for the light agree with the triangles.
    // The dark floor and what lies behind it have sharp edges that nobody sees.
    const seen = triangles(form, (i) => form.finishes[i] !== FINISH.under);
    let turned = 0;
    for (const corners of seen) {
      const normal = facing(form, corners);
      const [size, inside] = [Math.sqrt(dot(normal, normal)), corners.every(onMiddle)];
      const light = corners.reduce((sum, i) => sum + dot(normal, point(form.normals, i)), 0);
      if (!inside && light < -0.01 * size) turned += size / 2;
    }
    expect(turned).toBe(0);
    for (let i = 0; i < form.pieces.length; i++) {
      const normal = point(form.normals, i);
      expect(Math.abs(dot(normal, normal) - 1)).toBeLessThan(1e-3);
    }
  });

  it.each(every)("the $name at level $level fills its outline", ({ variant, level, shape }) => {
    const form = carForm(variant, level);
    const all = Array.from(form.pieces, (piece, i) => ({ piece, at: point(form.positions, i) }));
    const car = all.filter(({ piece }) => piece !== PIECE.ground && piece !== PIECE.sign);
    const most = (axis: number) => Math.max(...car.map(({ at }) => Math.abs(at[axis] as number)));
    for (const [axis, size] of [
      [0, shape.width / 2],
      [1, shape.height],
      [2, shape.length / 2],
    ] as const) {
      expect(most(axis)).toBeGreaterThan(0.95 * size);
      expect(most(axis)).toBeLessThan(1.05 * size);
    }
    expect(Math.min(...car.map(({ at }) => at[1]))).toBeCloseTo(0, 1);
  });

  it.each(every)("the wheels of the $name at level $level turn in their arches", (type) => {
    const form = carForm(type.variant, type.level);
    const { front, rear, wheel, arch } = CAR_DESIGNS[type.variant] as CarDesign;
    const hub = hubOf(type.shape);
    expect(arch).toBeGreaterThan(wheel + 0.02);
    // Front left, front right, rear left, rear right.
    [front, front, rear, rear].forEach((axle, k) => {
      const side = k % 2 === 0 ? 1 : -1;
      const from = ([x, y, z]: Point) => [
        Math.abs(x - side * hub),
        Math.hypot(y - wheel, z - axle),
      ];
      let tyre = 0;
      form.pieces.forEach((piece, i) => {
        const [across, away] = from(point(form.positions, i)) as [number, number];
        if (piece === PIECE.wheel + k) {
          tyre = Math.max(tyre, away);
          expect(across).toBeLessThan(0.11);
        } else if (form.finishes[i] === FINISH.paint && across < 0.11)
          // No painted point of the body is where the tyre turns.
          expect(away).toBeGreaterThan(wheel);
      });
      expect(tyre).toBeCloseTo(wheel, 6);
    });
  });

  it.each(every)("the plates and lamps of the $name at level $level are at their ends", (type) => {
    const form = carForm(type.variant, type.level);
    const { sill, plates } = CAR_DESIGNS[type.variant] as CarDesign;
    const { width, length } = type.shape;
    const where = (keep: (i: number) => boolean) =>
      Array.from(form.pieces.keys())
        .filter(keep)
        .map((i) => point(form.positions, i));
    const plate = where((i) => form.finishes[i] === FINISH.plate);
    expect(plate).toHaveLength(8);
    for (const [x, y, z] of plate) {
      const middle = z > 0 ? plates[0] : plates[1];
      // 52 cm by 11 cm, over the lower edge of the body and not wider than it.
      expect(Math.abs(x)).toBeCloseTo(0.26, 6);
      expect(Math.abs(y - middle)).toBeCloseTo(0.055, 6);
      expect(y).toBeGreaterThan(sill);
      expect(Math.abs(z)).toBeLessThan(1.05 * (length / 2));
      expect(Math.abs(z)).toBeGreaterThan(0.9 * (length / 2));
    }
    // REQ-075 lights them: front left, front right, rear left, rear right.
    for (let corner = 0; corner < 4; corner++) {
      const lamp = where((i) => form.pieces[i] === PIECE.lamp + corner);
      expect(lamp.length).toBeGreaterThan(3);
      const [side, end] = [corner % 2 === 0 ? 1 : -1, corner < 2 ? 1 : -1];
      for (const [x, , z] of lamp) {
        expect(side * x).toBeGreaterThan(0.16 * width);
        expect(end * z).toBeGreaterThan(0.35 * length);
      }
    }
    expect(where((i) => form.pieces[i] === PIECE.stoplamp)).toHaveLength(4);
  });

  it("are built once", () => {
    for (const { variant, level } of every)
      expect(carForm(variant, level)).toBe(carForm(variant, level));
  });
});
