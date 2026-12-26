// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-082: how the sheet of a car gives way. Pure maths on the points of a car (carForms.ts);
 * wrecks.ts puts them into the mesh.
 */
import type { CarDesign } from "./carDesigns";
import { PIECE, type CarForm } from "./carMold";
import { gridAt, type Press } from "./press";

/** A place that is pressed less than this (m) keeps its points. */
const TOUCHED = 0.005;
/** How far pressed sheet swells to the sides and to the ends, as a share of its place. */
const SWELL = { x: 0.1, z: 0.03 };
/** The folds of pressed sheet move its points this far (m). */
const FOLD = 0.035;
/** How far (rad) a wheel under a flat car leans out: it lies on its side. */
const LIE = 1.45;
/** Half the width of a tyre (m). */
const TYRE = 0.1;

/**
 * Uneven, but the same at the same place, so the sheet does not tear. From -1 to 1. Each wave bends
 * the other one, so that no pattern comes back.
 */
export function uneven(x: number, y: number, z: number): number {
  const one = 7.3 * x + 3.1 * z + 1.7 * Math.sin(2.3 * z + 4.1 * y + 0.6);
  const two = 6.1 * z - 3.7 * x + 2.6 * y + 1.9 * Math.sin(3.7 * x - 1.9 * z + 1.3);
  return 0.6 * Math.sin(one) + 0.4 * Math.sin(two + 1.4 * Math.sin(0.61 * one));
}

/** Presses the points of a car down to the heights of its grid. */
export function flatten(
  points: Float32Array,
  { positions, pieces }: CarForm,
  design: CarDesign,
  press: Press,
): void {
  if (press.version === 0) return;
  const hubs = [design.front, design.front, design.rear, design.rear];
  const aside = press.shape.width / 2 - TYRE;
  const wheels = hubs.map((z, i) => {
    const x = i % 2 === 0 ? aside : -aside;
    const room = gridAt(press, press.low, x, z);
    const lie = LIE * (1 - room / gridAt(press, press.whole, x, z));
    return { x, room, cos: Math.cos(lie), sin: Math.sin(lie) };
  });
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i] as number;
    if (piece === PIECE.ground) continue;
    const at = 3 * i;
    const [x, y, z] = [points[at], points[at + 1], points[at + 2]] as [number, number, number];
    if (piece >= PIECE.wheel && piece < PIECE.wheel + 4) {
      // It turns about its foot, with its top to the outside.
      const { x: foot, room, cos, sin } = wheels[piece - PIECE.wheel] as (typeof wheels)[number];
      const out = Math.sign(foot);
      const side = (x - foot) * out;
      points[at] = foot + out * (side * cos + y * sin);
      points[at + 1] = Math.min(room, Math.max(0, y * cos - (side - TYRE) * sin));
      continue;
    }
    const [restX, restZ] = [positions[at] as number, positions[at + 2] as number];
    const room = gridAt(press, press.low, restX, restZ);
    const whole = gridAt(press, press.whole, restX, restZ);
    if (whole - room < TOUCHED) continue;
    const flat = 1 - room / whole;
    const bend = FOLD * flat * uneven(restX, positions[at + 1] as number, restZ);
    points[at] = x * (1 + SWELL.x * flat) + bend;
    points[at + 1] = Math.min(room, (room * Math.max(0, y)) / whole + Math.abs(bend) / 2);
    points[at + 2] = z * (1 + SWELL.z * flat) + bend;
  }
}
