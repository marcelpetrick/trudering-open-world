// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Vector3,
  type Sphere,
} from "three";
import {
  createCarCollisionGrid,
  type CarCollisionGrid,
  type CollisionRing,
} from "../car/collision";
import { CAR_SHAPES, PAINTS, type CarShape } from "../npc/carShapes";
import type { Box } from "../npc/collision";
import { createCarGeometry } from "../npc/look";
import type { OrientedSite } from "./furniture";
import type { HeightAt } from "./markings";
import type { StreetVisibility } from "./instances";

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

/** Add solid car bodies to the same swept collision grid as building walls. */
export function withParkedCars(
  grid: CarCollisionGrid,
  sites: readonly OrientedSite[],
): CarCollisionGrid {
  if (!sites.length) return grid;
  const rings = parkedBoxes(sites).map(ringOf);
  const parked = createCarCollisionGrid(rings, [], grid.cellSize, "parked");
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
  const center = new Vector3();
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
    return {
      left: false,
      variant: variantAt(index),
      paint: new Color(PAINTS[index % PAINTS.length]),
      matrix: new Matrix4().makeRotationY(yawForCar(heading)).setPosition(x, y, z),
    };
  });

  function update(visible: StreetVisibility) {
    let count = 0;
    for (const car of parked) {
      center.copy(bounds.center).applyMatrix4(car.matrix);
      if (car.left || !visible(center, bounds.radius)) continue;
      mesh.setMatrixAt(count, car.matrix);
      variants.setX(count, car.variant);
      paints.setXYZ(count, car.paint.r, car.paint.g, car.paint.b);
      count++;
    }
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    variants.needsUpdate = true;
    paints.needsUpdate = true;
  }
  update(() => true);
  return {
    mesh,
    update,
    /** REQ-059: this car has left its place for good. Call update after it. */
    take(index: number) {
      (parked[index] as (typeof parked)[number]).left = true;
    },
    /** REQ-058: the tank has rolled over this car; it stays flat. Call update after it. */
    crush(index: number) {
      parked[index]?.matrix.multiply(FLATTENED);
    },
    triangles: (geometry.getAttribute("position").count * sites.length) / 3,
  };
}
