// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-082: a hard hit crumples the front, the rear, a side or the roof of a car by its energy.
import { describe, expect, it } from "vitest";
import { CAR_DESIGNS, type CarDesign } from "../../../src/cars/carDesigns";
import { carForm } from "../../../src/cars/carForms";
import { PIECE } from "../../../src/cars/carMold";
import { CAR_SHAPES, TINY_CAR, type CarShape } from "../../../src/cars/carShapes";
import {
  MOST_ROOF,
  MOST_SIDE,
  WHEEL_SAG,
  crunchPoints,
  hitCrunch,
  mostEnd,
  newCrunch,
  type CrunchHit,
} from "../../../src/cars/crunch";

const types = CAR_SHAPES.map((shape, variant) => [shape.name, variant] as const);
const SALOON = 1;
const shapeOf = (variant: number) => CAR_SHAPES[variant] as CarShape;
const designOf = (variant: number) => CAR_DESIGNS[variant] as CarDesign;

/** A hit at a speed (m/s) on the front, the rear, the left side or the roof. */
const front = (speed: number, x = 0): CrunchHit => ({ x, z: 2.25, dent: [0, 0, -1], speed });
const rear = (speed: number, x = 0): CrunchHit => ({ x, z: -2.25, dent: [0, 0, 1], speed });
const left = (speed: number, z = 0): CrunchHit => ({ x: 0.89, z, dent: [-1, 0, 0], speed });
const above = (speed: number): CrunchHit => ({ x: 0, z: 0, dent: [0, -1, 0], speed });

function after(variant: number, ...hits: CrunchHit[]) {
  const crunch = newCrunch();
  for (const hit of hits) hitCrunch(crunch, shapeOf(variant), designOf(variant), hit);
  return crunch;
}

/** The points of a car after the hits, and how much each one is folded. */
function shaped(
  variant: number,
  hits: CrunchHit[] | ReturnType<typeof newCrunch>,
  lost = [false, false, false, false],
) {
  const form = carForm(variant, 0);
  const points = form.positions.slice();
  const folds = new Float32Array(form.pieces.length);
  const crunch = Array.isArray(hits) ? after(variant, ...hits) : hits;
  crunchPoints(points, folds, form, shapeOf(variant), designOf(variant), crunch, lost);
  const { positions, pieces } = form;
  /** The largest or smallest value on an axis of the points that pass. */
  const reach = (
    axis: number,
    pass: (x: number, y: number, z: number, piece: number) => boolean,
    from: ArrayLike<number> = points,
  ) => {
    const values = Array.from(pieces).flatMap((piece, i) => {
      const [x, y, z] = positions.subarray(3 * i, 3 * i + 3) as unknown as [number, number, number];
      return pass(x, y, z, piece) ? [from[3 * i + axis] as number] : [];
    });
    return { low: Math.min(...values), high: Math.max(...values) };
  };
  return { form, points, folds, crunch, reach };
}
const isWheel = (piece: number) => piece >= PIECE.wheel && piece < PIECE.wheel + 4;
const isSheet = (piece: number) => piece < PIECE.wheel;

describe("how deep a hit goes (REQ-082)", () => {
  it("a hit up to 8 m/s only dents; above it the depth grows with the energy", () => {
    expect(after(SALOON, front(8)).ends).toEqual([0, 0, 0, 0]);
    const depth = after(SALOON, front(10)).ends[0];
    expect(depth).toBeCloseTo(0.035 * 6, 9);
    // The energies of two hits add up.
    expect(after(SALOON, front(10), front(10)).ends[0]).toBeCloseTo(depth * Math.SQRT2, 9);
  });

  it("each end, side and the roof counts for itself", () => {
    const deep = expect.closeTo(0.21, 9) as number;
    expect(after(SALOON, front(10))).toEqual({ ...newCrunch(), ends: [deep, deep, 0, 0] });
    expect(after(SALOON, rear(10))).toEqual({ ...newCrunch(), ends: [0, 0, deep, deep] });
    expect(after(SALOON, left(10, 0.4))).toEqual({
      ...newCrunch(),
      sides: [
        { depth: deep, z: expect.closeTo(0.4, 9) as number },
        { depth: 0, z: 0 },
      ],
    });
    const right = { x: -0.89, z: -0.5, dent: [1, 0, 0], speed: 10 } as const;
    expect(after(SALOON, right).sides).toEqual([
      { depth: 0, z: 0 },
      { depth: deep, z: -0.5 },
    ]);
    // A push from below bends nothing.
    expect(after(SALOON, { ...above(20), dent: [0, 1, 0] })).toEqual(newCrunch());
  });

  it("a hit at a corner goes deeper there; the place of a side moves with the energy", () => {
    const [near, far] = after(SALOON, front(10, 0.89)).ends;
    expect(near).toBeCloseTo(0.21, 9);
    expect(far).toBeCloseTo(0.21 * 0.25, 9);
    const { z } = after(SALOON, left(10, 1), left(10, -1)).sides[0];
    expect(z).toBeCloseTo(0, 9);
  });

  it("the roof gives way a little from 1.5 m/s", () => {
    expect(after(SALOON, above(1.5)).roof).toBe(0);
    expect(after(SALOON, above(2.5)).roof).toBeCloseTo(0.045 * 2, 9);
    expect(after(SALOON, above(40)).roof).toBe(MOST_ROOF);
  });

  it.each(types)("%s: many hard hits stop at a limit in front of the wheels", (_, variant) => {
    const hits = Array.from({ length: 5 }, () => [front(40), rear(40), left(40)]).flat();
    const { ends, sides } = after(variant, ...hits);
    const [most, behind] = [0, 1].map((end) =>
      mostEnd(shapeOf(variant), designOf(variant), end as 0 | 1),
    ) as [number, number];
    expect(ends).toEqual([most, most, behind, behind]);
    expect(sides[0].depth).toBe(MOST_SIDE);
    const { front: axle, wheel } = designOf(variant);
    expect(shapeOf(variant).length / 2 - most).toBeGreaterThanOrEqual(axle + wheel - 1e-9);
    // The tiny car has hardly any sheet in front of its wheels (REQ-026).
    expect(Math.min(most, behind)).toBeGreaterThan(variant === TINY_CAR ? 0.17 : 0.3);
    expect(most).toBeLessThanOrEqual(0.5);
  });
});

describe("the sheet of a crumpled car (REQ-082)", () => {
  it("a car without a hit keeps every point", () => {
    const { form, points, folds } = shaped(SALOON, []);
    expect(points.every((value, i) => value === form.positions[i])).toBe(true);
    expect(Math.max(...folds)).toBe(0);
  });

  it("a hit in front shortens the nose and folds the bonnet up; cabin and tail stay", () => {
    const { form, points, folds, crunch, reach } = shaped(SALOON, [front(15)]);
    const depth = crunch.ends[0];
    const nose = (x: number, _y: number, z: number, piece: number) =>
      isSheet(piece) && z > 2 && Math.abs(x) < 0.4;
    const shorter = reach(2, nose, form.positions).high - reach(2, nose).high;
    expect(shorter).toBeGreaterThan(depth - 0.06);
    expect(shorter).toBeLessThan(depth + 0.06);
    const bonnet = (x: number, y: number, z: number, piece: number) =>
      piece === PIECE.body && z > 1.4 && z < 1.9 && Math.abs(x) < 0.3 && y > 0.7;
    const lift = reach(1, bonnet).high - reach(1, bonnet, form.positions).high;
    expect(lift).toBeGreaterThan(0.12);
    expect(lift).toBeLessThan(0.35);
    form.pieces.forEach((piece, i) => {
      const z = form.positions[3 * i + 2] as number;
      if (z < 0.9 || isWheel(piece)) {
        const kept = [0, 1, 2].every((k) => points[3 * i + k] === form.positions[3 * i + k]);
        expect(kept).toBe(true);
        expect(folds[i]).toBe(0);
      }
    });
    expect(Math.max(...folds)).toBeGreaterThan(0.8);
  });

  it.each([
    ["bonnet", 0],
    ["boot", 1],
  ] as const)("without its lid the %s is a hollow and no fold", (_, end) => {
    const crunch = after(SALOON, front(15), rear(15));
    crunch.lids[end] = true;
    const { form, points } = shaped(SALOON, crunch);
    /** How far the highest sheet in the middle of the bonnet (0) or the boot (1) has come up. */
    const lift = (at: number) => {
      const heights = (from: Float32Array) =>
        Array.from(form.pieces).flatMap((piece, i) => {
          const [x, y, z] = form.positions.subarray(3 * i) as unknown as [number, number, number];
          const inside = at === 0 ? z > 1.4 && z < 1.9 : z < -1.95 && z > -2.15;
          const lid = piece === PIECE.body && inside && Math.abs(x) < 0.3 && y > 0.7;
          return lid ? [from[3 * i + 1] as number] : [];
        });
      return Math.max(...heights(points)) - Math.max(...heights(form.positions));
    };
    expect(lift(end)).toBeLessThan(-0.03);
    expect(lift(end)).toBeGreaterThan(-0.2);
    // The other lid is still there and folds up.
    expect(lift(1 - end)).toBeGreaterThan(0.05);
  });

  it("a hit behind springs the lid of a saloon; a hatchback has none", () => {
    const lift = (variant: number) => {
      const { form, reach } = shaped(variant, [rear(18)]);
      const { base } = designOf(variant);
      const lid = (x: number, y: number, z: number, piece: number) =>
        piece === PIECE.body && z < base - 0.1 && Math.abs(x) < 0.3 && y > 0.85;
      return reach(1, lid).high - reach(1, lid, form.positions).high;
    };
    expect(lift(SALOON)).toBeGreaterThan(0.08);
    expect(lift(0)).toBeLessThan(0.05);
  });

  it("a hit on a side pushes the doors in, with the wheel beside them; the other side stays", () => {
    const { form, reach } = shaped(SALOON, [left(14, 0.8)]);
    const door = (x: number, y: number, z: number, piece: number) =>
      piece === PIECE.body && x > 0.7 && y > 0.4 && y < 0.7 && Math.abs(z - 0.6) < 0.2;
    expect(reach(0, door).high).toBeLessThan(reach(0, door, form.positions).high - 0.2);
    const wheel = (own: number) => (_x: number, _y: number, _z: number, piece: number) =>
      piece === PIECE.wheel + own;
    const moved = (own: number, side: "low" | "high") =>
      reach(0, wheel(own))[side] - reach(0, wheel(own), form.positions)[side];
    // It keeps its form: both its sides move as one.
    expect(moved(0, "low")).toBeCloseTo(moved(0, "high"), 5);
    expect(moved(0, "low")).toBeLessThan(-0.1);
    expect(moved(1, "low")).toBe(0);
    const other = (x: number, _y: number, _z: number, piece: number) => isSheet(piece) && x < -0.5;
    expect(reach(0, other)).toEqual(reach(0, other, form.positions));
  });

  it("the roof comes down, the bonnet and the doors do not", () => {
    const { form, reach, crunch } = shaped(SALOON, [above(7)]);
    const roof = (x: number, y: number) => y > 1.36 && Math.abs(x) < 0.3;
    const down = reach(1, roof, form.positions).high - reach(1, roof).high;
    expect(down).toBeGreaterThan(crunch.roof - 0.03);
    expect(down).toBeLessThan(crunch.roof + 0.03);
    const below = (_x: number, y: number) => y < 0.8;
    for (const axis of [0, 1, 2])
      expect(reach(axis, below)).toEqual(reach(axis, below, form.positions));
  });

  it("the body hangs down over a wheel that is gone", () => {
    const { form, reach } = shaped(SALOON, [], [true, false, false, false]);
    const corner =
      (side: number, end: number) => (x: number, y: number, z: number, piece: number) =>
        piece === PIECE.body && side * x > 0.7 && end * z > 1.7 && y > 0.6;
    const down = (side: number, end: number) =>
      reach(1, corner(side, end), form.positions).high - reach(1, corner(side, end)).high;
    expect(down(1, 1)).toBeGreaterThan(0.6 * WHEEL_SAG);
    expect(down(1, 1)).toBeLessThanOrEqual(WHEEL_SAG);
    expect(down(-1, 1)).toBeLessThan(0.3 * WHEEL_SAG);
    expect(down(-1, -1)).toBeLessThan(0.05 * WHEEL_SAG);
  });

  it.each(types)("%s: hit from all sides it is still a car", (_, variant) => {
    const all = Array.from({ length: 3 }, () => [front(30), rear(30), left(30), above(30)]).flat();
    const { points, form } = shaped(variant, all);
    const { length, width, height } = shapeOf(variant);
    form.pieces.forEach((piece, i) => {
      if (piece === PIECE.ground) return;
      const [x, y, z] = points.subarray(3 * i, 3 * i + 3) as unknown as [number, number, number];
      expect(Math.abs(x)).toBeLessThan(width / 2 + 0.15);
      expect(Math.abs(z)).toBeLessThan(length / 2 + 0.1);
      expect(y).toBeGreaterThan(-0.06);
      expect(y).toBeLessThan(height + 0.15);
    });
  });
});
