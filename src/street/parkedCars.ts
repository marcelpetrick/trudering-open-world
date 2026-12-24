// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  type Sphere,
} from "three";
import {
  createCarCollisionGrid,
  type CarCollisionGrid,
  type CollisionRing,
  type Passing,
} from "../car/collision";
import { ROOF_HEIGHT } from "../car/roof";
import { CAR_SHAPES, PAINTS, type CarShape } from "../npc/carShapes";
import type { Box } from "../npc/collision";
import { createCarGeometry } from "../npc/look";
import type { OrientedSite } from "./furniture";
import type { HeightAt } from "./markings";
import { createPacking } from "./packing";

/** The body of the parked car in this row, as an index into CAR_SHAPES. */
export const variantAt = (index: number) => index % CAR_SHAPES.length;
const yawForCar = (heading: number) => Math.PI / 2 - heading;
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

/** What is left of a car under the tank: a third of its height, pressed out a little. */
const FLATTENED = new Matrix4().makeScale(1.06, 0.34, 1.03);

/** The outline of each parked car, to tell which one a crash touched (REQ-051). */
export function parkedBoxes(sites: readonly OrientedSite[]): Box[] {
  return sites.map(([x, z, heading], index) => {
    const { length, width } = CAR_SHAPES[variantAt(index)] as CarShape;
    return { x, z, heading: yawForCar(heading), halfLength: length / 2, halfWidth: width / 2 };
  });
}

/** The outline of a box as a ring of the collision grid. */
export function ringOf({ x, z, heading, halfLength, halfWidth }: Box): CollisionRing {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return CORNERS.map(([side, along]) => [
    x + side * halfWidth * cos + along * halfLength * sin,
    z - side * halfWidth * sin + along * halfLength * cos,
  ]);
}

/** A car in the air passes over a parked one from this height (m) on (REQ-067). */
export const PARKED = { top: ROOF_HEIGHT } as const satisfies Passing;

/** True while a vehicle flies over the cars, and over whatever lies on the street. */
export const isOver = (flight?: { readonly above: number }): boolean =>
  (flight?.above ?? 0) > PARKED.top;

/** Add solid car bodies to the same swept collision grid as building walls. */
export function withParkedCars(
  grid: CarCollisionGrid,
  sites: readonly OrientedSite[],
): CarCollisionGrid {
  if (!sites.length) return grid;
  const rings = parkedBoxes(sites).map(ringOf);
  const parked = createCarCollisionGrid(rings, [], grid.cellSize, "parked", PARKED);
  const cells = new Map(grid.cells);
  for (const [key, items] of parked.cells) cells.set(key, [...(cells.get(key) ?? []), ...items]);
  return { ...grid, cells };
}

/** Draw the traffic bodies at fixed sites, using the same body and paint attributes. */
export function instanceParkedCars(sites: readonly OrientedSite[], heightAt: HeightAt) {
  if (!sites.length) return;
  const geometry = createCarGeometry();
  geometry.computeBoundingSphere();
  const bounds = geometry.boundingSphere as Sphere;
  const variants = new InstancedBufferAttribute(new Float32Array(sites.length), 1);
  const paints = new InstancedBufferAttribute(new Float32Array(sites.length * 3), 3);
  geometry.setAttribute("instanceVariant", variants);
  geometry.setAttribute("instancePaint", paints);
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.6,
    metalness: 0.05,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute float variant;
attribute float paint;
attribute float instanceVariant;
attribute vec3 instancePaint;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
if (abs(variant - instanceVariant) > 0.5) transformed = vec3(0.0);`,
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
vColor.rgb = mix(vColor.rgb, instancePaint, paint);`,
      );
  };
  const mesh = new InstancedMesh(geometry, material, sites.length);
  mesh.name = "Parked cars";
  mesh.frustumCulled = false;
  const parked = sites.map(([x, z, heading], index) => {
    const y = heightAt(x, z);
    const matrix = new Matrix4().makeRotationY(yawForCar(heading)).setPosition(x, y, z);
    return {
      gone: false,
      variant: variantAt(index),
      paint: new Color(PAINTS[index % PAINTS.length]),
      matrix,
      center: bounds.center.clone().applyMatrix4(matrix),
      radius: bounds.radius,
    };
  });

  const packing = createPacking(
    mesh,
    parked,
    [mesh.instanceMatrix, variants, paints],
    ({ matrix, variant, paint }, slot) => {
      mesh.setMatrixAt(slot, matrix);
      variants.setX(slot, variant);
      paints.setXYZ(slot, paint.r, paint.g, paint.b);
    },
  );
  packing.update(() => true);
  return {
    mesh,
    update: packing.update,
    /** REQ-059: these cars have left their places for good. */
    take(indices: readonly number[]) {
      for (const index of indices) (parked[index] as (typeof parked)[number]).gone = true;
      packing.refresh([]);
    },
    /** REQ-058: the tank has rolled over this car; it stays flat. */
    crush(index: number) {
      const car = parked[index];
      if (!car) return;
      car.matrix.multiply(FLATTENED);
      car.center.copy(bounds.center).applyMatrix4(car.matrix);
      packing.refresh([car]);
    },
    triangles: (geometry.getAttribute("position").count * sites.length) / 3,
  };
}
