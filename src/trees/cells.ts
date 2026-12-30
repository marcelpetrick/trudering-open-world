// SPDX-License-Identifier: GPL-3.0-or-later
// Trees by square of the map. A square that lies on one side of every distance limit needs no look
// at its trees when the camera moves (REQ-073).
import { Vector3, type Matrix4 } from "three";
import { SHADOW_DISTANCE, lodLevel } from "./lod";

/** Side of a square in metres. */
const CELL = 64;
/** Room in metres for rounding, so that a tree on the edge of a square is not missed. */
const SLACK = 0.01;
/** A plant, also a felled one, stays within this many of its heights from its centre. */
export const CROWN = 1.25;

interface Standing {
  readonly instance: { readonly centre: Vector3; readonly matrix: Matrix4 };
}

export interface Cell<T> {
  plants: T[];
  centre: Vector3;
  /** All centres of the plants are within this distance of `centre`. */
  radius: number;
  /** The plants with their crowns are within this distance of `centre`. */
  extent: number;
  /** Whether the camera saw the square in the last sort. */
  seen: boolean;
  /** The state that all plants share since the last sort; undefined while they differ. */
  state: string | undefined;
}

export function treeCells<T extends Standing>(plants: readonly T[]): Cell<T>[] {
  const squares = new Map<string, T[]>();
  for (const plant of plants) {
    const { x, z } = plant.instance.centre;
    const key = `${Math.floor(x / CELL)} ${Math.floor(z / CELL)}`;
    const list = squares.get(key);
    if (list) list.push(plant);
    else squares.set(key, [plant]);
  }
  return [...squares.values()].map((list) => {
    const centre = new Vector3();
    for (const { instance } of list) centre.addScaledVector(instance.centre, 1 / list.length);
    const reach = Math.max(...list.map(({ instance }) => centre.distanceTo(instance.centre)));
    const heights = list.map(({ instance }) => instance.matrix.getMaxScaleOnAxis());
    const extent = reach + CROWN * Math.max(...heights);
    return { plants: list, centre, radius: reach + SLACK, extent, seen: true, state: undefined };
  });
}

/** The state of a square whose plants are all impostors and cast no shadow. */
export const FAR_STATE = "3 false";

/**
 * The state that every plant of the cell has for the nearest of the `eyes`, or undefined if they may
 * differ.
 */
export function sharedState(
  { centre, radius }: Cell<unknown>,
  eyes: readonly Vector3[],
): string | undefined {
  let level = Infinity;
  let casts = false;
  for (const eye of eyes) {
    const distance = eye.distanceTo(centre);
    const across = Math.hypot(centre.x - eye.x, centre.z - eye.z);
    const from = lodLevel(distance - radius);
    const inside = across + radius < SHADOW_DISTANCE;
    if (from !== lodLevel(distance + radius)) return undefined;
    if (inside !== across - radius < SHADOW_DISTANCE) return undefined;
    level = Math.min(level, from);
    casts ||= inside;
  }
  return `${level} ${casts}`;
}
