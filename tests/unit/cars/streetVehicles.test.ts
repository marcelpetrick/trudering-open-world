// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: the red car, the buggy and the school bus as types of the traffic, with their real numbers.
import { describe, expect, it } from "vitest";
import { bus } from "../../../src/car/busSpec";
import { buggy, redHatchback } from "../../../src/car/spec";
import { CAR_COLOURS } from "../../../src/missions/paint";
import { CAR_DESIGNS } from "../../../src/cars/carDesigns";
import {
  ALL_SHAPES,
  BUGGY,
  BUS,
  CAR_MIX,
  CAR_SHAPES,
  RED_CAR,
  heightOf,
  isMenuType,
  paintOf,
} from "../../../src/cars/carShapes";
import { createPileup } from "../../../src/cars/pileup";
import { newPress } from "../../../src/cars/press";
import { GEARS, MENU_SPECS } from "../../../src/cars/streetVehicles";

const OWN = [redHatchback, buggy, bus];
const KINDS = [RED_CAR, BUGGY, BUS];

describe("REQ-103 the vehicles of the menu in the traffic", () => {
  it("come after the types of the mould, with the size and the mass of the menu's", () => {
    expect(KINDS).toEqual([CAR_SHAPES.length, CAR_SHAPES.length + 1, CAR_SHAPES.length + 2]);
    expect(ALL_SHAPES.slice(0, CAR_SHAPES.length)).toEqual(CAR_SHAPES);
    const size = ({ length, width, height, mass }: (typeof OWN)[number]) => [
      ...[length, width, height, mass],
    ];
    expect(KINDS.map((kind) => size(ALL_SHAPES[kind] as never))).toEqual(OWN.map(size));
    expect(size(ALL_SHAPES[BUS] as never)).toEqual([10, 2.5, 3, 9000]);
    expect(MENU_SPECS).toEqual(OWN);
    expect([RED_CAR - 1, ...KINDS].map(isMenuType)).toEqual([false, true, true, true]);
  });

  it("have a cabin inside the body", () => {
    for (const kind of KINDS) {
      const shape = ALL_SHAPES[kind] as (typeof ALL_SHAPES)[number];
      const { belt, cabinRear, cabinFront, roofRear, roofFront, length, height } = shape;
      expect(belt).toBeLessThan(height);
      expect(-length / 2).toBeLessThanOrEqual(cabinRear);
      expect(cabinRear).toBeLessThanOrEqual(roofRear);
      expect(roofRear).toBeLessThan(roofFront);
      expect(roofFront).toBeLessThanOrEqual(cabinFront);
      expect(cabinFront).toBeLessThanOrEqual(length / 2);
    }
  });

  it("stand as no parked car: the mix of the streets has none of them", () => {
    expect(CAR_MIX.some(isMenuType)).toBe(false);
  });

  it("have wheels where the menu's have them, and the others where their design has them", () => {
    expect(GEARS).toHaveLength(ALL_SHAPES.length);
    expect(GEARS[RED_CAR]).toEqual({ wheel: 0.32, front: 1.3, rear: -1.3 });
    expect(GEARS[BUGGY]).toEqual({ wheel: 0.37, front: 1.2, rear: -1.2 });
    expect(GEARS[BUS]).toEqual({ wheel: 0.48, front: 2.7, rear: -2.5 });
    const { wheel, front, rear } = CAR_DESIGNS[3] as (typeof CAR_DESIGNS)[number];
    expect(GEARS[3]).toEqual({ wheel, front, rear });
  });

  it("the red car is always red, the buggy has some colours, and four of five buses are yellow", () => {
    const paints = (kind: number) => Array.from({ length: 25 }, (_, i) => paintOf(kind, i));
    const hex = (id: string) => CAR_COLOURS.find((one) => one.id === id)?.hex;
    expect(new Set(paints(RED_CAR))).toEqual(new Set([hex("red")]));
    expect(new Set(paints(BUGGY))).toEqual(
      new Set(["red", "yellow", "orange", "green", "blue"].map(hex)),
    );
    expect(paints(BUS).filter((paint) => paint === hex("yellow"))).toHaveLength(20);
    expect(new Set(paints(BUS))).toEqual(new Set([hex("yellow"), hex("white")]));
  });

  it("are hit with their own mass and size", () => {
    const pileup = createPileup({ groundAt: () => 0 }, () => undefined);
    KINDS.forEach((variant, i) => {
      const pose = { x: 100 * i, z: 0, heading: 0 };
      pileup.take({ id: i, variant, paint: 0, speed: 0 }, pose);
    });
    expect(pileup.wrecks.map(({ body }) => body.mass)).toEqual([1250, 760, 9000]);
    expect(pileup.boxes().map(({ halfLength }) => 2 * halfLength)).toEqual([4.1, 3.5, 10]);
    expect(KINDS.map(heightOf)).toEqual([1.51, 1.74, 3]);
    expect(KINDS.map((kind) => Math.max(...newPress(kind).whole))).toEqual(
      OWN.map(({ height }) => Math.fround(height)),
    );
  });
});
