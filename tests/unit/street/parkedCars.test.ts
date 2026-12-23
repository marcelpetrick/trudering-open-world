// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Color,
  InstancedMesh,
  Matrix4,
  type BufferGeometry,
  type Mesh,
  type MeshStandardMaterial,
} from "three";
import { describe, expect, it } from "vitest";
import { collideCar, createCarCollisionGrid } from "../../../src/car/collision";
import { CAR_SHAPES, PAINTS } from "../../../src/npc/carShapes";
import type { Box } from "../../../src/npc/collision";
import { createBody } from "../../../src/npc/flight";
import type { Wreck } from "../../../src/npc/pileup";
import { parkedCarAt } from "../../../src/police/chase";
import { parkedBoxes, withParkedCars } from "../../../src/street/parkedCars";
import { createStreetLife, parseStreetLife } from "../../../src/street";
import { fakeCanvas } from "./fakeCanvas";

const data = parseStreetLife({
  parkedCars: [
    [7, 2, 0],
    [600, 0, Math.PI / 2],
  ],
});

it("packs the stationary traffic geometry and its paint with the visible car transforms", () => {
  const life = createStreetLife(data, { terrain: () => 3 }, fakeCanvas());
  const cars = life.group.getObjectByName("Parked cars") as InstancedMesh<
    BufferGeometry,
    MeshStandardMaterial
  >;
  expect(cars).toBeInstanceOf(InstancedMesh);
  expect(cars.count).toBe(2);
  expect(Array.from(cars.instanceMatrix.array.slice(12, 15))).toEqual([7, 3, 2]);
  expect(cars.instanceMatrix.array[8]).toBe(1);
  expect(cars.geometry.getAttribute("instanceVariant").getX(0)).toBe(0);
  const colour = new Color(PAINTS[0]);
  const paints = cars.geometry.getAttribute("instancePaint");
  expect([paints.getX(0), paints.getY(0), paints.getZ(0)]).toEqual(
    [colour.r, colour.g, colour.b].map(Math.fround),
  );
  const shader = {
    vertexShader: "#include <common>\n#include <begin_vertex>\n#include <color_vertex>",
  };
  cars.material.onBeforeCompile(shader as never, {} as never);
  expect(shader.vertexShader).toContain("attribute float instanceVariant;");
  expect(shader.vertexShader).toContain("if (abs(variant - instanceVariant) > 0.5)");
  expect(shader.vertexShader).toContain("mix(vColor.rgb, instancePaint, paint)");
  life.updateView({ x: 600, z: 0 });
  expect(cars.count).toBe(1);
  expect(cars.geometry.getAttribute("instanceVariant").getX(0)).toBe(1);
  expect(Array.from(cars.instanceMatrix.array.slice(12, 15))).toEqual([600, 3, 0]);
});

it("adds a solid aligned with the visible body and preserves existing trunk collisions", () => {
  const grid = createCarCollisionGrid([], [{ x: 7, z: 9, radius: 0.3 }]);
  const combined = withParkedCars(grid, data.parkedCars);
  expect(withParkedCars(grid, [])).toBe(grid);
  const hit = (z: number) => {
    const start = { x: 3, z, heading: Math.PI / 2, speed: 10, steerAngle: 0 };
    return collideCar(combined, start, { ...start, x: 12 }).contact;
  };
  expect(hit(2)?.kind).toBe("building");
  expect(hit(5)).toBeUndefined();
  expect(hit(9)?.kind).toBe("tree");
});

it("finds the parked car of a crash by the box that the grid stands for (REQ-051)", () => {
  const sites = [
    [0, 0, 0],
    [30, 0, 0.7],
    [60, 0, Math.PI / 2],
    [90, 0, -2.1],
  ] as const;
  const boxes = parkedBoxes(sites);
  expect(boxes[0]).toEqual({
    x: 0,
    z: 0,
    heading: Math.PI / 2,
    halfLength: 1.95,
    halfWidth: 0.86,
  });
  const grid = withParkedCars(createCarCollisionGrid([], []), sites);
  sites.forEach(([x, z], index) => {
    for (let k = 0; k < 8; k++) {
      const heading = (k * Math.PI) / 4;
      const from = {
        x: x - 8 * Math.sin(heading),
        z: z - 8 * Math.cos(heading),
        heading,
        speed: 10,
        steerAngle: 0,
      };
      const { contact } = collideCar(grid, from, { ...from, x, z });
      if (!contact) throw new Error("no contact");
      expect(parkedCarAt(boxes, [contact.point[0], contact.point[1]])).toBe(index);
    }
  });
});

describe("parked cars that a hit shoves away (REQ-059)", () => {
  const box = parkedBoxes(data.parkedCars)[0] as Box;
  const [shape] = CAR_SHAPES;
  const car = (crushed?: number): Wreck => ({
    ...{ id: 0, variant: 0, paint: PAINTS[0] as number, startX: 0, startZ: 0, unseen: 0, hitAt: 0 },
    body: createBody({ ...box, z: box.z + 5, speed: 0 }, shape, 3),
    ...(crushed !== undefined && { crushed }),
  });

  it("draws the car at its new place instead of the old one, dented and without hazard lights", () => {
    const life = createStreetLife(data, { terrain: () => 3 }, fakeCanvas());
    const cars = life.group.getObjectByName("Parked cars") as InstancedMesh;
    const before = cars.count;
    life.showShoved([car()]);
    expect(cars.count).toBe(before - 1);
    const mesh = life.group.getObjectByName("NPC wreck") as Mesh;
    expect(mesh.position.toArray()).toEqual([box.x, 3, box.z + 5]);
    expect(mesh.castShadow).toBe(cars.castShadow);
    const colours = [...mesh.geometry.getAttribute("color").array];
    expect(Math.max(...colours)).toBeLessThan(2);
    const nose = () => [...mesh.geometry.getAttribute("position").array];
    const smooth = nose();
    life.dentShoved({
      ...{ index: 0, x: box.x + shape.length / 2, y: 3.55, z: box.z + 5 },
      ...{ dent: [-1, 0, 0], speed: 8 },
    });
    expect(nose()).not.toEqual(smooth);
    life.showShoved([car(1)]);
    expect(mesh.scale.y).toBeCloseTo(0.34, 9);
    // It stays away from its old place in a new view.
    life.updateView({ x: box.x, z: box.z });
    expect(cars.count).toBe(0);
  });

  it("does nothing in a street without parked cars", () => {
    const empty = createStreetLife(parseStreetLife({}), { terrain: () => 3 }, fakeCanvas());
    expect(() => empty.showShoved([])).not.toThrow();
    expect(empty.group.getObjectByName("NPC wreck")).toBeUndefined();
  });
});

describe("things that the tank rolls over (REQ-058)", () => {
  it("presses that parked car flat where it stands, and it stays flat in a new view", () => {
    const life = createStreetLife(data, { terrain: () => 3 }, fakeCanvas());
    const cars = life.group.getObjectByName("Parked cars") as InstancedMesh;
    const heights = () =>
      Array.from({ length: cars.count }, (_, i) => {
        const matrix = new Matrix4();
        cars.getMatrixAt(i, matrix);
        return [matrix.elements[12], matrix.elements[13], matrix.elements[5]];
      });
    life.crushParkedCar(1);
    const flat = Math.fround(0.34);
    expect(heights()).toEqual([
      [7, 3, 1],
      [600, 3, flat],
    ]);
    life.updateView({ x: 600, z: 0 });
    expect(heights()).toEqual([[600, 3, flat]]);
    // A car that is not there changes nothing, also in a street without parked cars.
    life.crushParkedCar(-1);
    expect(heights()).toEqual([[600, 3, flat]]);
    const empty = createStreetLife(parseStreetLife({}), { terrain: () => 3 }, fakeCanvas());
    expect(() => empty.crushParkedCar(0)).not.toThrow();
  });
});
