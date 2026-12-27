// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: the colours of the paint shop, the stored choice and where painting works.
import { describe, expect, it } from "vitest";
import {
  CAR_COLOURS,
  colourOf,
  createCarPaint,
  FIRST_COLOUR,
  PAINT_STORAGE_KEY,
  paintShopAt,
} from "../../../src/missions/paint";
import { blocked, memory, place } from "./fixtures";

const KMH = 1 / 3.6;

describe("the colours", () => {
  it("are at least eight different ones, with the first red and a yellow", () => {
    expect(CAR_COLOURS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(CAR_COLOURS.map(({ id }) => id)).size).toBe(CAR_COLOURS.length);
    expect(new Set(CAR_COLOURS.map(({ hex }) => hex)).size).toBe(CAR_COLOURS.length);
    // The paint of src/car/model.ts.
    expect(FIRST_COLOUR).toEqual({ id: "red", hex: 0xb8142c });
    expect(CAR_COLOURS[0]).toBe(FIRST_COLOUR);
    // The stored choice holds the id, so an id must never change.
    expect(CAR_COLOURS.map(({ id }) => id)).toEqual([
      "red",
      "yellow",
      "orange",
      "green",
      "turquoise",
      "blue",
      "violet",
      "white",
      "silver",
      "black",
    ]);
  });

  it("are RGB values", () => {
    for (const { hex } of CAR_COLOURS) {
      expect(Number.isInteger(hex) && hex >= 0 && hex <= 0xffffff).toBe(true);
    }
  });
});

describe("the stored colour", () => {
  it("is none until the player chooses one: each vehicle has a first colour (REQ-050)", () => {
    const storage = memory();
    const paint = createCarPaint(() => storage);
    expect(paint.current).toBeUndefined();
    paint.set("yellow");
    expect(paint.current?.id).toBe("yellow");
    expect([...storage.values]).toEqual([[PAINT_STORAGE_KEY, "yellow"]]);
    expect(PAINT_STORAGE_KEY).toBe("trudering-open-world.car-colour");
    expect(createCarPaint(() => storage).current?.id).toBe("yellow");
  });

  it("is none for an unknown value and a blocked storage", () => {
    expect(createCarPaint(() => memory({ [PAINT_STORAGE_KEY]: "🎨" })).current).toBeUndefined();
    expect(createCarPaint(blocked).current).toBeUndefined();
  });

  it("is the first red when the player chooses one that does not exist", () => {
    const paint = createCarPaint(() => memory());
    paint.set("🎨");
    expect(paint.current).toBe(FIRST_COLOUR);
  });

  it("is found by its id, else there is none", () => {
    expect(colourOf("yellow")).toEqual({ id: "yellow", hex: 0xf2c014 });
    expect([colourOf("🎨"), colourOf(null), colourOf(undefined)]).toEqual([
      ...[undefined, undefined, undefined],
    ]);
  });

  it("still changes when nothing can be stored", () => {
    const paint = createCarPaint(blocked);
    paint.set("blue");
    expect(paint.current?.id).toBe("blue");
  });
});

describe("the paint shop", () => {
  const near = place("car_repair", 0, 0);
  const next = place("car_repair", 12, 0);
  const places = [place("bakery", 0, 0), near, next];
  const car = (x: number, kmh = 0) => ({
    mode: "car" as const,
    pogo: false,
    x,
    z: 0,
    speed: kmh * KMH,
  });

  it.each([
    ["at 10 m", car(-10), near],
    ["at 10.01 m", car(-10.01), undefined],
    ["at 9.9 km/h", car(0, 9.9), near],
    ["at 10 km/h", car(0, 10), undefined],
    ["reversing at 9.9 km/h", car(0, -9.9), near],
    ["reversing at 10 km/h", car(0, -10), undefined],
    ["on foot", { ...car(0), mode: "walk" as const }, undefined],
    ["in the fly view", { ...car(0), mode: "fly" as const }, undefined],
    ["between two shops, the nearer one", car(7), next],
    ["between two shops, the other one", car(5), near],
  ])("paints %s", (_name, player, shop) => {
    expect(paintShopAt(player, places)).toBe(shop);
  });

  it("is the nearer one also from north to south", () => {
    const north = place("car_repair", 0, 100);
    const south = place("car_repair", 0, 112);
    const player = { ...car(0), z: 107 };
    expect(paintShopAt(player, [north, south])).toBe(south);
    expect(paintShopAt({ ...player, z: 105 }, [south, north])).toBe(north);
  });

  it("is closed at a bakery", () => {
    expect(paintShopAt(car(0), [place("bakery", 0, 0)])).toBeUndefined();
  });
});
