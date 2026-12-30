// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-082: how the sheet of a car goes where a tank presses it. The drawn car is as high as the
// grid of press.ts says, for every body type.
import { describe, expect, it } from "vitest";
import { CAR_DESIGNS, type CarDesign } from "../../../src/cars/carDesigns";
import { carForm } from "../../../src/cars/carForms";
import { PIECE } from "../../../src/cars/carMold";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { flatten } from "../../../src/cars/crumple";
import { heightAt, newPress, pressUnder, type Press } from "../../../src/cars/press";

const types = CAR_SHAPES.map((shape, variant) => [shape.name, variant] as const);
const car = { x: 0, z: 0, heading: 0 };
const isWheel = (piece: number) => piece >= PIECE.wheel && piece < PIECE.wheel + 4;

/** The points of a car that was pressed by `press`. */
function shaped(variant: number, press: Press) {
  const form = carForm(variant, 0);
  const points = form.positions.slice();
  flatten(points, form, CAR_DESIGNS[variant] as CarDesign, press);
  return { form, points };
}

/** The tank passes along the car, `aside` metres to its left, from its front to its tail. */
function pressAlong(press: Press, aside: number, from = 8, to = -8) {
  for (let z = from; z >= to; z -= 0.1) pressUnder(press, car, { x: aside, z, heading: Math.PI });
}

describe("the sheet of a pressed car (REQ-082)", () => {
  it.each(types)("%s: a whole car keeps every point", (_, variant) => {
    const { form, points } = shaped(variant, newPress(variant));
    expect(points).toEqual(form.positions);
  });

  it.each(types)("%s: no point is above the height that the physics knows", (_, variant) => {
    const press = newPress(variant);
    for (const aside of [0, 1.4, -1.4]) pressAlong(press, aside);
    const { form, points } = shaped(variant, press);
    const over = Array.from(form.pieces, (piece, i) => {
      if (piece === PIECE.ground) return 0;
      const [x, z] = [form.positions[3 * i] as number, form.positions[3 * i + 2] as number];
      return (points[3 * i + 1] as number) - heightAt(press, x, z);
    });
    // A wheel lies as high as its middle: that of a wide van is a little higher at its outer edge.
    const [wheels, others] = [true, false].map((wheel) =>
      Math.max(...over.filter((_, i) => isWheel(form.pieces[i] as number) === wheel)),
    );
    expect(wheels).toBeLessThan(0.04);
    expect(others).toBeLessThan(0.03);
    // Nothing goes under the road, and nothing flies away.
    const lowest = Array.from(form.pieces, (_piece, i) => points[3 * i + 1] as number);
    expect(Math.min(...lowest)).toBeGreaterThan(-0.05);
    expect(points.every((value) => Math.abs(value) < 3.4)).toBe(true);
  });

  it("only the bonnet goes down when the tank is on the bonnet", () => {
    const press = newPress(1);
    // The right track is on the middle of the car.
    pressAlong(press, 1.4, 8, 3.6);
    const { form, points } = shaped(1, press);
    const highest = (from: number, to: number) =>
      Math.max(
        ...Array.from(form.pieces, (piece, i) => {
          const z = form.positions[3 * i + 2] as number;
          const inside = piece === PIECE.body && z > from && z < to;
          return inside && Math.abs(form.positions[3 * i] as number) < 0.3
            ? (points[3 * i + 1] as number)
            : 0;
        }),
      );
    expect(highest(1.6, 2.3)).toBeLessThan(0.45);
    expect(highest(-1, -0.5)).toBeGreaterThan(0.9);
  });

  it("a pressed wheel leans out and lies beside the car, a free one stands", () => {
    const press = newPress(1);
    pressAlong(press, 2.2);
    const { form, points } = shaped(1, press);
    const span = (piece: number, axis: number) => {
      const values = Array.from(form.pieces.keys())
        .filter((i) => form.pieces[i] === piece)
        .map((i) => points[3 * i + axis] as number);
      return [Math.min(...values), Math.max(...values)] as const;
    };
    const half = (CAR_SHAPES[1]?.width ?? 0) / 2;
    // The left wheels are under the track.
    for (const wheel of [PIECE.wheel, PIECE.wheel + 2]) {
      expect(span(wheel, 1)[1]).toBeLessThan(0.3);
      expect(span(wheel, 0)[1]).toBeGreaterThan(half + 0.2);
    }
    const radius = (CAR_DESIGNS[1] as CarDesign).wheel;
    for (const wheel of [PIECE.wheel + 1, PIECE.wheel + 3])
      expect(span(wheel, 1)[1]).toBeCloseTo(2 * radius, 2);
    expect(Array.from(form.pieces).filter(isWheel).length).toBeGreaterThan(0);
  });
});
