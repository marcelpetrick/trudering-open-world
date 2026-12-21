// SPDX-License-Identifier: GPL-3.0-or-later
import { Box3, DataTexture, Mesh, Object3D, Vector3 } from "three";
import { expect, it } from "vitest";
import { createPicnicModel } from "../../../src/picnic/model";

const ground = (x: number, z: number) => 10 + 0.1 * (x - 3) + (z > 7.021 ? 0.12 : 0);
const placement = { x: 3, z: 7, yaw: Math.PI / 2, ground };

it("unfolds a 1.6 m blanket over sloping ground and a kerb, then folds it again", () => {
  const model = createPicnicModel();
  const bounds = new Box3();

  model.update(placement, 0);
  model.group.updateMatrixWorld(true);
  bounds.setFromObject(model.blanket);
  const folded = bounds.getSize(new Vector3());
  expect(folded.x).toBeLessThan(0.2);
  expect(folded.z).toBeLessThan(0.6);

  model.update(placement, 0.5);
  model.group.updateMatrixWorld(true);
  bounds.setFromObject(model.blanket);
  const unfolding = bounds.getSize(new Vector3());
  expect(unfolding.x).toBeGreaterThan(folded.x);
  expect(unfolding.x).toBeLessThan(1.6);
  expect(unfolding.z).toBeGreaterThan(folded.z);
  expect(unfolding.z).toBeLessThan(1.6);

  model.update(placement, 0.85);
  model.group.updateMatrixWorld(true);
  expect(bounds.setFromObject(model.blanket).getSize(new Vector3()).x).toBeLessThan(1.6);

  model.update(placement, 1);
  model.group.updateMatrixWorld(true);
  bounds.setFromObject(model.blanket);
  expect(bounds.min.x).toBeCloseTo(2.2);
  expect(bounds.min.z).toBeCloseTo(6.2);
  expect(bounds.max.x).toBeCloseTo(3.8);
  expect(bounds.max.z).toBeCloseTo(7.8);
  expect(bounds.min.y).toBeGreaterThan(9.92);
  expect(bounds.max.y).toBeGreaterThan(10.2);

  const positions = model.blanket.geometry.getAttribute("position");
  const vertex = new Vector3();
  for (let i = 0; i < positions.count; i++) {
    model.blanket.localToWorld(vertex.fromBufferAttribute(positions, i));
    const gap = vertex.y - ground(vertex.x, vertex.z);
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(0.04);
  }

  model.update(placement, 0);
  model.group.updateMatrixWorld(true);
  expect(bounds.setFromObject(model.blanket).getSize(new Vector3())).toEqual(folded);
});

it("opens a hinged basket and sets the table with three grounded settings", () => {
  const model = createPicnicModel();
  const lid = model.basket.getObjectByName("picnic-basket-lid") as Object3D;
  const plate = model.group.getObjectByName("picnic-biscuits") as Object3D;
  model.update(placement, 0);
  expect(lid.rotation.x).toBeCloseTo(0);
  for (const prop of [model.basket, model.teapot, plate, ...model.cups]) {
    expect(prop.visible).toBe(false);
  }

  model.update(placement, 0.67);
  expect(model.basket.visible).toBe(false);
  expect(model.teapot.visible).toBe(false);

  model.update(placement, 0.82);
  expect(model.basket.visible).toBe(true);
  expect(lid.rotation.x).toBeCloseTo(-0.525);
  expect(model.teapot.visible).toBe(true);
  expect(model.cups.map((cup) => cup.visible)).toEqual([false, false, false]);

  model.update(placement, 1);
  expect(lid.rotation.x).toBeCloseTo(-1.75);
  expect(model.cups).toHaveLength(3);
  for (const prop of [model.basket, model.teapot, plate, ...model.cups]) {
    const { x, y, z } = prop.getWorldPosition(new Vector3());
    expect(prop.visible).toBe(true);
    expect(y - ground(x, z)).toBeCloseTo(0.026);
    expect(Math.abs(x - placement.x)).toBeLessThan(0.8);
    expect(Math.abs(z - placement.z)).toBeLessThan(0.8);
  }
  expect(model.cups.map((cup) => cup.position.x)).toEqual([-0.17, -0.4, 0.4]);
  expect(model.cups.map((cup) => cup.position.z)).toEqual([-0.1, 0.22, 0.22]);
});

it("lifts and tips the teapot toward the walker's cup only while pouring", () => {
  const model = createPicnicModel();
  const stream = model.group.getObjectByName("picnic-tea-stream") as Object3D;
  const rest = new Vector3();
  model.update(placement, 1);
  model.teapot.getWorldPosition(rest);
  expect(stream.visible).toBe(false);

  model.update(placement, 1, 0.5);
  expect(model.teapot.getWorldPosition(new Vector3()).y - rest.y).toBeCloseTo(0.13);
  expect(stream.visible).toBe(false);

  model.update(placement, 1, 1);
  const mid = model.teapot.getWorldPosition(new Vector3());
  expect(mid.y - rest.y).toBeCloseTo(0.26);
  expect(model.teapot.rotation.x).toBeCloseTo(0.54);
  expect(stream.visible).toBe(true);
  expect(stream.scale.y).toBeGreaterThan(0.1);

  model.update(placement, 1, 0);
  expect(model.teapot.getWorldPosition(new Vector3())).toEqual(rest);
  expect(model.teapot.rotation.x).toBe(0);
  expect(stream.visible).toBe(false);
});

it("weaves red and ivory checks and draws each prop as one mesh per movable part", () => {
  const model = createPicnicModel();
  const map = model.blanket.material.map as DataTexture;
  expect(map).toBeInstanceOf(DataTexture);
  const { data, width } = map.image as { data: Uint8Array; width: number };
  const texel = (x: number, y: number) =>
    Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 3));
  const cream = texel(16, 16);
  const red = texel(40, 15);
  expect(cream[1]).toBeGreaterThan(200);
  expect(red[0]).toBeGreaterThan(110);
  expect(red[1]).toBeLessThan(50);
  expect(texel(40, 40)).toEqual(cream);
  expect(texel(41, 15)).not.toEqual(red);

  const meshes: Mesh[] = [];
  model.group.traverse((child) => {
    if (child instanceof Mesh) meshes.push(child as Mesh);
  });
  expect(meshes).toHaveLength(9);
  expect(meshes.every((mesh) => !Array.isArray(mesh.material))).toBe(true);
});
