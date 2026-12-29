// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-102: the edge of the map as numbers. The game area is a union of circles (worldArea.ts), and an
 * invisible wall stands on its rim. The red line runs 5 m before that wall. Pure.
 */
import type { Circle } from "../game/worldArea";

/** The line is so far (m) before the wall: one length of the red car. */
export const LINE = 5;
/** Two points of the line are so far apart (m). */
export const SPACING = 1;
/** Halvings that find where the line passes from one circle to the next. */
const HALVINGS = 20;

export interface Spot {
  readonly x: number;
  readonly z: number;
}

/** A point of the line, with the direction in which the wall is. */
export interface LinePoint extends Spot {
  readonly outX: number;
  readonly outZ: number;
}

export interface Border {
  /** So far (m) inside the wall a place is; below 0 outside. */
  depth(x: number, z: number): number;
  /** The heading (radians, as of a car) that leads straight away from the wall. */
  inward(x: number, z: number): number;
  /** The line in pieces without a gap: one for each circle and each stretch of its rim. */
  readonly line: readonly (readonly LinePoint[])[];
}

export function createBorder(circles: readonly Circle[]): Border {
  const depthIn = ([cx, cz, radius]: Circle, x: number, z: number) =>
    radius - Math.hypot(x - cx, z - cz);
  const depth = (x: number, z: number) =>
    circles.reduce((most, circle) => Math.max(most, depthIn(circle, x, z)), -Infinity);

  /** The parts of the rim of one circle that no other circle covers. */
  function piecesOf(circle: Circle): LinePoint[][] {
    const [cx, cz, radius] = circle;
    const reach = radius - LINE;
    const at = (angle: number): LinePoint => {
      const [outX, outZ] = [Math.sin(angle), Math.cos(angle)];
      return { x: cx + reach * outX, z: cz + reach * outZ, outX, outZ };
    };
    const shows = (angle: number) => {
      const { x, z } = at(angle);
      return circles.every((other) => other === circle || depthIn(other, x, z) <= LINE);
    };
    const count = Math.ceil((2 * Math.PI * reach) / SPACING);
    const step = (2 * Math.PI) / count;
    /** The angle between a hidden and a shown one at which the line ends. */
    function end(hidden: number, shown: number) {
      for (let i = 0; i < HALVINGS; i++) {
        const middle = (hidden + shown) / 2;
        if (shows(middle)) shown = middle;
        else hidden = middle;
      }
      return at(shown);
    }
    const pieces: LinePoint[][] = [];
    // One step more than the round, so that a whole circle closes.
    for (let i = 0, before = false; i <= count; i++) {
      const now = shows(i * step);
      if (now) {
        if (!before) pieces.push(i > 0 ? [end((i - 1) * step, i * step)] : []);
        pieces.at(-1)?.push(at(i * step));
      } else if (before) pieces.at(-1)?.push(end(i * step, (i - 1) * step));
      before = now;
    }
    return pieces;
  }

  return {
    depth,
    inward(x, z) {
      const [first, ...others] = circles as readonly [Circle, ...Circle[]];
      const [cx, cz] = others.reduce(
        (best, circle) => (depthIn(circle, x, z) > depthIn(best, x, z) ? circle : best),
        first,
      );
      return Math.atan2(cx - x, cz - z);
    },
    line: circles.flatMap(piecesOf),
  };
}
