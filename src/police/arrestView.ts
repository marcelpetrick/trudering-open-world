// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The camera of the arrest scene (REQ-061). It stands still beside the scene, where the line to the
 * figure is free of walls, trees and vehicles, and shows the figure and the police car. Pure.
 */
import { circleOutOfBox, type Box } from "../cars/collision";

interface Place {
  readonly x: number;
  readonly z: number;
}
interface Point extends Place {
  readonly y: number;
}

export interface ViewSetting {
  /** The feet of the figure. */
  readonly figure: Point;
  readonly police: Place;
  /** Where the camera is now. */
  readonly camera: Place;
  /** The vehicles around, and how high they are. */
  readonly vehicles: readonly (Box & { readonly height: number })[];
  /** True within `room` metres (0.3 without a number) of a wall, a roof, the ground or a tree. */
  readonly solid: (x: number, y: number, z: number, room?: number) => boolean;
}

export const VIEW = {
  /** The camera looks at this height above the feet (m). */
  target: 1,
  /** It sees the figure down to this height, if a side allows it. */
  feet: 0.3,
  /** It stands this far away: the first distance with a free side counts. */
  distances: [5.6, 4.8, 4.2, 3.2],
  /** It looks this far from the figure towards the police car (m), at most 30 % of the way. */
  shift: 1.6,
  /** It keeps this far from the vehicles (m), so that none fills the picture, if a side allows it. */
  beside: 1.3,
  /** And this far from leaves and walls (m), for the same reason. */
  leaves: 1,
  /** Nobody of the street is drawn this near to it (m). */
  clear: 1.5,
  /** It stands this much higher than it looks, as a share of the distance. */
  rise: 0.27,
  /** Height above the feet when no side is free. */
  above: 5,
} as const;

/** Sides that are looked at, and the step along the line of sight (m). */
const SIDES = 16;
const PROBE = 0.35;
/** The camera keeps this far from a vehicle. */
const CLEAR = 0.3;

export function pickView({ figure, police, camera, vehicles, solid }: ViewSetting): {
  readonly eye: Point;
  readonly target: Point;
} {
  const share = Math.min(
    0.3,
    VIEW.shift / Math.hypot(police.x - figure.x, police.z - figure.z, 1e-6),
  );
  const target = {
    x: figure.x + share * (police.x - figure.x),
    y: figure.y + VIEW.target,
    z: figure.z + share * (police.z - figure.z),
  };
  const angleTo = ({ x, z }: Place) => Math.atan2(x - figure.x, z - figure.z);
  const [toPolice, toCamera] = [angleTo(police), angleTo(camera)];
  const blocked = (x: number, y: number, z: number) =>
    solid(x, y, z) ||
    vehicles.some((box) => {
      if (y > figure.y + box.height + CLEAR) return false;
      return circleOutOfBox(x, z, CLEAR, box) !== undefined;
    });
  const isFree = (eye: Point, distance: number, from: Point) => {
    // The first metre round the figure belongs to the officers.
    for (let along = 1; along <= distance; along += PROBE) {
      const t = along / distance;
      const at = (a: number, b: number) => a + (b - a) * t;
      if (blocked(at(from.x, eye.x), at(from.y, eye.y), at(from.z, eye.z))) return false;
    }
    return !blocked(eye.x, eye.y, eye.z);
  };
  const feet = { x: figure.x, y: figure.y + VIEW.feet, z: figure.z };
  // Best from the side of the line to the police car, then on the side where the camera was.
  const sides = Array.from({ length: SIDES }, (_, i) => (i * 2 * Math.PI) / SIDES)
    .map((angle) => ({
      angle,
      cost: Math.abs(Math.cos(angle - toPolice)) - 0.6 * Math.cos(angle - toCamera),
    }))
    .sort((a, b) => a.cost - b.cost);
  const besideCars = ({ x, z }: Place) =>
    vehicles.some((box) => circleOutOfBox(x, z, VIEW.beside, box) !== undefined);
  const wanted = [
    // First a side that shows the feet too, away from the vehicles and from leaves,
    (eye: Point, distance: number) =>
      !solid(eye.x, eye.y, eye.z, VIEW.leaves) && !besideCars(eye) && isFree(eye, distance, feet),
    // then one with leaves beside the picture, else one over the roof of a car.
    (eye: Point, distance: number) => !besideCars(eye) && isFree(eye, distance, feet),
    () => true,
  ];
  for (const suits of wanted) {
    for (const distance of VIEW.distances) {
      for (const { angle } of sides) {
        const eye = {
          x: figure.x + distance * Math.sin(angle),
          y: target.y + VIEW.rise * distance,
          z: figure.z + distance * Math.cos(angle),
        };
        if (!isFree(eye, distance, target)) continue;
        if (suits(eye, distance)) return { eye, target };
      }
    }
  }
  const eye = {
    x: figure.x + 1.5 * Math.sin(toCamera),
    y: figure.y + VIEW.above,
    z: figure.z + 1.5 * Math.cos(toCamera),
  };
  return { eye, target };
}
