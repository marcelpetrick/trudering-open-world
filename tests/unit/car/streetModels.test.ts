// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: the vehicles of the traffic are made of the very models of the menu: the same outline, the
// same colours, lamps, wheels and driver, with a limit for their triangles.
import type { BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { bakeStreetModel, RECIPES } from "../../../src/car/streetModels";
import { ALL_SHAPES, BUGGY, BUS, RED_CAR, type CarShape } from "../../../src/cars/carShapes";
import { KIND, type MenuForms } from "../../../src/cars/menuForm";
import { createMenuMaterial } from "../../../src/cars/menuMaterial";
import { GEARS, MENU_SPECS, type Gear } from "../../../src/cars/streetVehicles";
import { allAtOnce } from "../../../src/guard/steps";
import { LAMPS_OF } from "../../../src/night/vehicles";
import { createAnyVehicle } from "./anyVehicle";

const TYPES = [RED_CAR, BUGGY, BUS] as const;
const made = new Map<number, MenuForms>(
  TYPES.map((type, i) => {
    const model = createAnyVehicle((MENU_SPECS[i] as (typeof MENU_SPECS)[number]).id);
    return [type, allAtOnce(bakeStreetModel(type, model))];
  }),
);
const formsOf = (type: number) => made.get(type) as MenuForms;

/** The points with their numbers, and how many triangles each kind has. */
function read(form: BufferGeometry) {
  const [place, look, tint] = ["position", "look", "tint"].map((name) => form.getAttribute(name));
  if (!place || !look || !tint || !form.index) throw new Error("no form");
  const points = Array.from({ length: place.count }, (_, i) => ({
    ...{ x: place.getX(i), y: place.getY(i), z: place.getZ(i) },
    ...{ kind: look.getX(i), piece: look.getY(i) },
    colour: [tint.getX(i), tint.getY(i), tint.getZ(i)] as const,
  }));
  const triangles = new Map<number, number>();
  for (let i = 0; i < form.index.count; i += 3) {
    const { kind } = points[form.index.getX(i)] as (typeof points)[number];
    triangles.set(kind, (triangles.get(kind) ?? 0) + 1);
  }
  const extent = (some: typeof points) => {
    const span = (axis: "x" | "y" | "z") => {
      const values = some.map((point) => point[axis]);
      return [Math.min(...values), Math.max(...values)] as const;
    };
    return { x: span("x"), y: span("y"), z: span("z") };
  };
  return { points, triangles, count: form.index.count / 3, extent };
}

it("REQ-073 each form brings the shader of the traffic with it, so the start has none", () => {
  for (const type of TYPES) expect(formsOf(type).material).toBe(createMenuMaterial);
});

describe.each(TYPES)("REQ-103 the body of type %s in the traffic", (type) => {
  const { near, far } = formsOf(type);
  const shape = ALL_SHAPES[type] as CarShape;

  it("has as many triangles as its limits allow, and the ground under it", () => {
    const { near: most, far: few } = RECIPES[type] as (typeof RECIPES)[number];
    expect(read(near).count).toBeGreaterThan(0.95 * most);
    expect(read(near).count).toBeLessThanOrEqual(most + 2);
    // REQ-103: 1500 for a car, and 2000 for the bus.
    expect(read(far).count).toBeGreaterThan(0.95 * few);
    expect(read(far).count).toBeLessThanOrEqual(type === BUS ? 2000 : 1500);
    for (const form of [near, far]) expect(read(form).triangles.get(KIND.shade)).toBe(2);
  });

  it.each(["near", "far"] as const)("fills the outline of the menu's vehicle, %s", (level) => {
    const { points, extent } = read(formsOf(type)[level]);
    const body = extent(points.filter(({ kind }) => kind !== KIND.shade));
    // Its mirrors stand out of the outline.
    expect(body.x[1]).toBeGreaterThan(shape.width / 2 - 0.05);
    expect(body.x[0]).toBeLessThan(-shape.width / 2 + 0.05);
    expect(body.y[0]).toBeGreaterThan(-0.05);
    expect(body.y[0]).toBeLessThan(0.05);
    expect(Math.abs(body.y[1] - shape.height)).toBeLessThan(0.1);
    expect(body.z[1] - body.z[0]).toBeGreaterThan(shape.length - 0.15);
    expect(body.z[1] - body.z[0]).toBeLessThan(shape.length + 0.15);
  });

  it.each(["near", "far"] as const)("has its lamps where they shine at night, %s", (level) => {
    const { points } = read(formsOf(type)[level]);
    const id = (MENU_SPECS[type - RED_CAR] as (typeof MENU_SPECS)[number]).id;
    const { front, rear } = LAMPS_OF[id];
    for (const [kind, [aside, high, ahead]] of [
      [KIND.headlamp, front],
      [KIND.taillamp, rear],
    ] as const)
      for (const side of [1, -1]) {
        const away = points
          .filter((point) => point.kind === kind)
          .map(({ x, y, z }) => Math.hypot(x - side * aside, y - high, z - ahead));
        expect(Math.min(...away)).toBeLessThan(0.3);
      }
  });

  it.each(["near", "far"] as const)("has four wheels that turn about their hubs, %s", (level) => {
    const { points, extent } = read(formsOf(type)[level]);
    const { front, rear, wheel } = GEARS[type] as Gear;
    for (let corner = 0; corner < 4; corner++) {
      const { x, y, z } = extent(points.filter(({ piece }) => piece === 1 + corner));
      const middle = [y, z].map(([low, high]) => (low + high) / 2);
      expect(Math.sign(x[0] + x[1])).toBe(corner % 2 === 0 ? 1 : -1);
      expect(Math.abs((middle[0] as number) - wheel)).toBeLessThan(0.06);
      expect(Math.abs((middle[1] as number) - (corner < 2 ? front : rear))).toBeLessThan(0.06);
      expect(y[1] - y[0]).toBeGreaterThan(1.7 * wheel);
    }
  });

  it("has a driver from near", () => {
    const { triangles, points, extent } = read(near);
    expect(triangles.get(KIND.driver)).toBeGreaterThan(100);
    // On the left seat, or behind the wheel in the middle.
    const { x, z } = extent(points.filter(({ kind }) => kind === KIND.driver));
    expect(x[0] + x[1]).toBeGreaterThan(-0.2);
    expect(z[1]).toBeLessThan(shape.length / 2);
    // From afar the glass is dark; the buggy has none.
    expect(read(far).triangles.has(KIND.driver)).toBe(type === BUGGY);
  });
});

describe("REQ-103 what makes each of them the menu's vehicle", () => {
  it("only the bumpers of the red car can come off", () => {
    const pieces = (type: number) =>
      new Set(read(formsOf(type).near).points.map(({ piece }) => piece));
    expect([...pieces(RED_CAR)].toSorted()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    for (const type of [BUGGY, BUS]) expect([...pieces(type)].toSorted()).toEqual([0, 1, 2, 3, 4]);
    const { points, extent } = read(formsOf(RED_CAR).near);
    const [front, rear] = [5, 6].map((piece) => extent(points.filter((p) => p.piece === piece)).z);
    expect(front?.[1]).toBeGreaterThan(1.9);
    expect(rear?.[0]).toBeLessThan(-1.9);
  });

  it("the bus keeps the orange sign of the school at its rear, near and far", () => {
    const orange = ([r, g, b]: readonly [number, number, number]) => r > 0.5 && g < 0.4 && b < 0.1;
    const { near, far } = formsOf(BUS);
    for (const form of [near, far]) {
      const sign = read(form).points.filter(
        ({ kind, colour, z }) => kind === KIND.plain && orange(colour) && z < -4.9,
      );
      expect(sign.length).toBeGreaterThan(3);
    }
  });

  it("from afar nothing is left of the seats behind the dark windows of the bus", () => {
    const seats = (form: BufferGeometry) =>
      read(form).points.filter(
        ({ kind, piece, x, y, z }) =>
          kind === KIND.plain &&
          piece === 0 &&
          Math.abs(x) < 1 &&
          y > 0.6 &&
          y < 2.7 &&
          Math.abs(z) < 4.5,
      ).length;
    expect(seats(formsOf(BUS).near)).toBeGreaterThan(500);
    expect(seats(formsOf(BUS).far)).toBeLessThan(40);
  });

  it("is made in steps that no picture notices", () => {
    let steps = 0;
    for (const work = bakeStreetModel(BUGGY, createAnyVehicle("buggy")); !work.next().done;)
      steps++;
    expect(steps).toBeGreaterThan(80);
  });
});
