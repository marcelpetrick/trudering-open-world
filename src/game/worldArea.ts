// SPDX-License-Identifier: GPL-3.0-or-later
import { MathUtils } from "three";

/** Local metres, with positive X east and positive Z south. */
export interface WorldBounds {
  xMin: number;
  zMin: number;
  xMax: number;
  zMax: number;
}

export type Circle = readonly [x: number, z: number, radius: number];

export interface WorldShape {
  extent: number;
  radius: number;
  bounds?: WorldBounds;
  area?: { circles: readonly Circle[] };
}

export type ContainsPoint = (x: number, z: number) => boolean;

export function fitsBounds(
  { xMin, zMin, xMax, zMax }: WorldBounds,
  x: number,
  z: number,
  r: number,
) {
  return x >= xMin + r && x <= xMax - r && z >= zMin + r && z <= zMax - r;
}

/** The point itself when a circle widened by margin holds it, else the nearest widened rim. */
function nearestInCircles(circles: readonly Circle[], x: number, z: number, margin: number) {
  let nearest = { x, z, over: Infinity };
  for (const [cx, cz, radius] of circles) {
    const reach = radius + margin;
    const distance = Math.hypot(x - cx, z - cz);
    if (distance <= reach) return { x, z };
    if (distance - reach < nearest.over) {
      const scale = reach / distance;
      nearest = { x: cx + (x - cx) * scale, z: cz + (z - cz) * scale, over: distance - reach };
    }
  }
  return { x: nearest.x, z: nearest.z };
}

export function readWorldArea({ extent, radius, bounds, area }: WorldShape) {
  const rect = bounds ?? { xMin: -extent, zMin: -extent, xMax: extent, zMax: extent };
  const circles: readonly Circle[] = area?.circles ?? [[0, 0, radius]];
  return {
    bounds: rect,
    /** The rim of their union is the edge of the map (REQ-102). */
    circles,
    contains: (x: number, z: number) =>
      fitsBounds(rect, x, z, 0) && circles.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) <= r),
    /**
     * Keeps the fly target within margin metres of the circles and inside the bounds. Each
     * circle centre lies inside the bounds, so the bounds clamp keeps the point in its circle.
     */
    clampFlyTarget(x: number, z: number, margin: number) {
      const near = nearestInCircles(circles, x, z, margin);
      return {
        x: MathUtils.clamp(near.x, rect.xMin, rect.xMax),
        z: MathUtils.clamp(near.z, rect.zMin, rect.zMax),
      };
    },
  };
}
