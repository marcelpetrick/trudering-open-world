// SPDX-License-Identifier: GPL-3.0-or-later
import { Group, Matrix4, Vector3 } from "three";
import {
  createCarCollisionGrid,
  type CarCollisionGrid,
  type CollisionRing,
} from "../car/collision";
import { LEVEL_COUNT, carForm } from "../cars/carForms";
import {
  STILL,
  createCarMeshes,
  drawUnseen,
  levelFor,
  plateOf,
  type CarHost,
} from "../cars/carFleet";
import { CAR_SHAPES, paintOf, variantOf, type CarShape } from "../cars/carShapes";
import type { Box, CarBox } from "../cars/collision";
import { bodyHeading } from "../cars/flight";
import { wreckHeight, type Wreck } from "../cars/pileup";
import { FLAT_HEIGHT } from "../cars/press";
import { MOST_CARS } from "../npc/spawn";
import type { OrientedSite } from "./furniture";
import type { HeightAt } from "./markings";
import { createPacking, EVERYTHING, type Sight } from "./packing";

/** The body of the parked car in this row, as an index into CAR_SHAPES. */
export const variantAt = variantOf;
const yawForCar = (heading: number) => Math.PI / 2 - heading;
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

/** A simple flat car: a third of its height, pressed out a little. */
const FLATTENED = new Matrix4().makeScale(1.06, 0.34, 1.03);

/** The outline of each parked car, to tell which one a crash touched (REQ-051). */
export function parkedBoxes(sites: readonly OrientedSite[]): CarBox[] {
  return sites.map(([x, z, site], index) => {
    const { length, width, height } = CAR_SHAPES[variantAt(index)] as CarShape;
    const heading = yawForCar(site);
    return { x, z, heading, halfLength: length / 2, halfWidth: width / 2, height };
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

/** Add solid car bodies, each as high as it is, to the same swept grid as building walls. */
export function withParkedCars(
  grid: CarCollisionGrid,
  sites: readonly OrientedSite[],
): CarCollisionGrid {
  if (!sites.length) return grid;
  const boxes = parkedBoxes(sites);
  const cells = new Map(grid.cells);
  for (const top of new Set(boxes.map(({ height }) => height))) {
    const rings = boxes.filter(({ height }) => height === top).map(ringOf);
    const parked = createCarCollisionGrid(rings, [], grid.cellSize, "parked", { top });
    for (const [key, items] of parked.cells) cells.set(key, [...(cells.get(key) ?? []), ...items]);
  }
  return { ...grid, cells };
}

/** Draws the bodies of the traffic cars at fixed sites, in the same levels of detail (REQ-077). */
export function instanceParkedCars(sites: readonly OrientedSite[], heightAt: HeightAt) {
  if (!sites.length) return;
  const mesh = new Group();
  mesh.name = "Parked cars";
  const parked = sites.map(([x, z, heading], index) => {
    const variant = variantAt(index);
    const { length, width, height } = CAR_SHAPES[variant] as CarShape;
    const middle = new Vector3(0, height / 2, 0);
    const matrix = new Matrix4().makeRotationY(yawForCar(heading));
    matrix.setPosition(x, heightAt(x, z), z);
    return {
      ...{
        gone: false,
        variant,
        paint: paintOf(variant, index),
        plate: plateOf(index),
      },
      ...{ matrix, middle, center: middle.clone().applyMatrix4(matrix) },
      radius: Math.hypot(length, width, height) / 2,
    };
  });

  /**
   * The level of each car for the view of now. It depends on the level before (levelFor), so each view
   * keeps its own (REQ-104).
   */
  const allFar = () => new Uint8Array(parked.length).fill(LEVEL_COUNT - 1);
  let levelOf = allFar();
  const kept = new WeakMap<Sight, Uint8Array<ArrayBuffer>>();

  const levels = createCarMeshes("Parked cars", sites.length + MOST_CARS).map((cars, level) => {
    mesh.add(cars.mesh);
    /** Each level packs all cars, but sees only its own ones. */
    const items = parked.map((car, index) => ({
      ...{ car, center: car.center, radius: car.radius },
      get gone() {
        return car.gone || levelOf[index] !== level;
      },
    }));
    const packing = createPacking(cars.mesh, items, cars.slots, ({ car }, slot) => {
      cars.mesh.setMatrixAt(slot, car.matrix);
      cars.look(slot, car.variant, car.paint, car.plate);
      cars.pose(slot, STILL);
    });
    packing.update(EVERYTHING);
    return { cars, items, packing };
  });
  const refresh = (changed: readonly number[]) => {
    for (const { items, packing } of levels)
      packing.refresh(changed.map((index) => items[index] as (typeof items)[number]));
  };
  /** The moving cars are drawn in the first slots of the same meshes. */
  const host: CarHost = {
    meshes: levels.map(({ cars }) => cars),
    lead(level, count) {
      (levels[level] as (typeof levels)[number]).packing.lead(count);
    },
  };
  return {
    ...{ mesh, host },
    /** Draws each level once unseen, until the returned function runs. */
    rehearse: () => drawUnseen(host.meshes),
    /** Packs the cars that this view shows, each at the level for its distance from the eye. */
    update(sight: Sight, eye: { readonly x: number; readonly y?: number; readonly z: number }) {
      levelOf = kept.get(sight) ?? allFar();
      kept.set(sight, levelOf);
      parked.forEach(({ center: { x, y, z } }, index) => {
        const above = y - (eye.y ?? y);
        const distance = Math.hypot(x - eye.x, above, z - eye.z);
        levelOf[index] = levelFor(distance, levelOf[index]);
      });
      for (const { packing } of levels) packing.update(sight);
    },
    /** For a view that shows the same as before: only the moving cars can have changed. */
    follow() {
      for (const { packing } of levels) packing.follow();
    },
    /** REQ-059: these cars have left their places for good. */
    take(indices: readonly number[]) {
      for (const index of indices) (parked[index] as (typeof parked)[number]).gone = true;
      refresh([]);
    },
    /** REQ-082: a car that was moved or pressed is drawn as a simple one again, where it is now. */
    settle(wreck: Wreck) {
      const { id, body } = wreck;
      const car = parked[id] as (typeof parked)[number];
      car.gone = false;
      car.matrix.makeRotationY(bodyHeading(body));
      car.matrix.setPosition(body.x, body.y - body.halfHeight, body.z);
      if (wreckHeight(wreck) <= FLAT_HEIGHT) car.matrix.multiply(FLATTENED);
      car.center.copy(car.middle).applyMatrix4(car.matrix);
      refresh([id]);
    },
    /** All cars at the level that most of them have, the far one. */
    triangles: (sites.length * carForm(0, LEVEL_COUNT - 1).index.length) / 3,
  };
}

export type ParkedCars = NonNullable<ReturnType<typeof instanceParkedCars>>;
