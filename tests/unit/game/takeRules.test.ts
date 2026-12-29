// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-098: which car F takes, which of the left cars go, and who sees it.
import { describe, expect, it } from "vitest";
import type { Box } from "../../../src/cars/collision";
import { ENTER_DISTANCE } from "../../../src/game/mode";
import {
  carsToGo,
  gapTo,
  LEFT_GOES,
  nearestCar,
  OFFICER_SEES,
  sees,
} from "../../../src/game/takeRules";

const here = { x: 0, z: 0 };
/** A car that points north, its side so far (m) east of the player. */
const beside = (gap: number, id = 0): { readonly id: number; readonly box: Box } => ({
  id,
  box: { x: gap + 1, z: 0, heading: 0, halfLength: 2, halfWidth: 1 },
});

describe("REQ-098 the car that F takes", () => {
  it("is the nearest one within the reach of F", () => {
    expect(gapTo(here, beside(1.5).box)).toBeCloseTo(1.5);
    expect(nearestCar(here, [beside(3, 1), beside(1, 2), beside(2, 3)], undefined)?.id).toBe(2);
    expect(nearestCar(here, [beside(ENTER_DISTANCE, 1)], undefined)?.id).toBe(1);
    expect(nearestCar(here, [beside(ENTER_DISTANCE + 0.01)], undefined)).toBeUndefined();
    expect(nearestCar(here, [beside(9)].slice(1), undefined)).toBeUndefined();
  });

  it("is the first of two at the same distance", () => {
    expect(nearestCar(here, [beside(1, 1), beside(1, 2)], undefined)?.id).toBe(1);
  });

  it("is none when the own vehicle is as near", () => {
    expect(nearestCar(here, [beside(1)], 1)).toBeUndefined();
    expect(nearestCar(here, [beside(1, 5)], 1.01)?.id).toBe(5);
  });
});

describe("REQ-098 the cars that the player has left", () => {
  const at = (id: number, x: number) => ({ id, box: { ...beside(0).box, x } });
  const gone = (cars: readonly ReturnType<typeof at>[], seen = false) =>
    carsToGo(cars, here, () => seen).map(({ id }) => id);

  it("stay while there are two", () => {
    expect(gone([at(1, 500), at(2, 500)])).toEqual([]);
  });

  it("lose the oldest of three, only out of view and more than 80 m away", () => {
    const more = [at(2, 500), at(3, 500)];
    expect(gone([at(1, LEFT_GOES + 0.1), ...more])).toEqual([1]);
    expect(gone([at(1, LEFT_GOES), ...more])).toEqual([]);
    expect(gone([at(1, LEFT_GOES + 0.1), ...more], true)).toEqual([]);
  });
});

describe("REQ-098 an officer", () => {
  const free = () => false;
  it("sees 40 m far, and not through a house", () => {
    expect(sees(here, { x: OFFICER_SEES, z: 0 }, free)).toBe(true);
    expect(sees(here, { x: OFFICER_SEES + 0.1, z: 0 }, free)).toBe(false);
    expect(sees(here, { x: 20, z: 0 }, (x) => x > 9 && x < 11)).toBe(false);
    expect(sees(here, { x: 8, z: 0 }, (x) => x > 9 && x < 11)).toBe(true);
    expect(sees(here, here, free)).toBe(true);
  });
});
