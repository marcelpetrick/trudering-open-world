// SPDX-License-Identifier: GPL-3.0-or-later
// The part of the world that the big map shows (REQ-063): north up, in CSS pixels.
import type { WorldBounds } from "../game/worldArea";
import type { Spot } from "./network";

export interface View {
  /** The place in the middle of the window. */
  readonly x: number;
  readonly z: number;
  /** CSS pixels per metre. */
  readonly scale: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** At this scale a house is about 40 pixels wide. */
export const MAX_SCALE = 4;
/** The map opens no closer than this, however near the goal is. */
const OPEN_SCALE = 1;
/** Free space around the places in view when the map opens, in CSS pixels. */
const FREE = 50;

export function toScreen(view: View, size: Size, { x, z }: Spot): [x: number, y: number] {
  return [size.width / 2 + (x - view.x) * view.scale, size.height / 2 + (z - view.z) * view.scale];
}

export function toWorld(view: View, size: Size, x: number, y: number): Spot {
  return {
    x: view.x + (x - size.width / 2) / view.scale,
    z: view.z + (y - size.height / 2) / view.scale,
  };
}

/** Keeps the window inside the world; a world smaller than the window stands in its middle. */
export function clampView({ x, z, scale }: View, size: Size, bounds: WorldBounds): View {
  const axis = (value: number, low: number, high: number, half: number) =>
    high - low <= 2 * half ? (low + high) / 2 : Math.min(Math.max(value, low + half), high - half);
  return {
    x: axis(x, bounds.xMin, bounds.xMax, size.width / 2 / scale),
    z: axis(z, bounds.zMin, bounds.zMax, size.height / 2 / scale),
    scale,
  };
}

function limitScale(scale: number, size: Size, { xMin, xMax, zMin, zMax }: WorldBounds): number {
  const whole = Math.min(size.width / (xMax - xMin), size.height / (zMax - zMin));
  return Math.min(Math.max(scale, whole), MAX_SCALE);
}

/** Zooms by a factor; the place under the point (x, y) stays there. */
export function zoomView(
  view: View,
  size: Size,
  bounds: WorldBounds,
  x: number,
  y: number,
  factor: number,
): View {
  const scale = limitScale(view.scale * factor, size, bounds);
  const place = toWorld(view, size, x, y);
  return clampView(
    {
      x: place.x - (x - size.width / 2) / scale,
      z: place.z - (y - size.height / 2) / scale,
      scale,
    },
    size,
    bounds,
  );
}

/** Moves the map by CSS pixels, as a finger drags it. */
export function moveView(view: View, size: Size, bounds: WorldBounds, dx: number, dy: number) {
  const { x, z, scale } = view;
  return clampView({ x: x - dx / scale, z: z - dy / scale, scale }, size, bounds);
}

/** The closest view that shows every place clear of the edge. */
export function fitView(spots: readonly Spot[], size: Size, bounds: WorldBounds): View {
  const xs = spots.map(({ x }) => x);
  const zs = spots.map(({ z }) => z);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...zs), Math.max(...zs)];
  const scale = Math.min(
    OPEN_SCALE,
    (size.width - 2 * FREE) / Math.max(right - left, 1),
    (size.height - 2 * FREE) / Math.max(bottom - top, 1),
  );
  return clampView(
    { x: (left + right) / 2, z: (top + bottom) / 2, scale: limitScale(scale, size, bounds) },
    size,
    bounds,
  );
}
