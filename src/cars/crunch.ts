// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-082: a hard hit crumples a car: its front or its rear gets shorter in front of the wheels and
 * the lid there folds up, a side goes in, the roof comes down a little. The depth grows with the
 * energy of all hits there, up to a limit at which it still is a car. Pure maths on the points of a
 * car (carForms.ts); the small dent at the place of the hit is in wreck.ts.
 */
import type { CarDesign } from "./carDesigns";
import { sample } from "./carCurve";
import { PIECE, type CarForm } from "./carMold";
import type { CarShape } from "./carShapes";
import { uneven } from "./crumple";

/** Depth (m) by the speed (m/s): `per` times the root of the energy that is more than `from`. */
const BODY = { from: 8, per: 0.035 };
const ROOF = { from: 1.5, per: 0.045 };
/** The deepest that an end, a side and the roof go in (m). */
const MOST_END = 0.5;
export const MOST_SIDE = 0.35;
export const MOST_ROOF = 0.18;
/** A hit at one corner reaches the other one with this share of its depth. */
const FAR_CORNER = 0.25;
/** A side goes in over so much of its length (m) to both sides of the hit. */
const SIDE_REACH = 1.3;
/** Of the sheet that a hit saves in length, this share of a sharp fold goes up. */
const TENT = 0.6;
/** Where the ridge of the fold is along the lid, from the window (0) to the end of the car (1). */
const RIDGE = [0.48, 0.7] as const;
/** Where a lid is gone, the car is hollow so deep (m). */
const HOLLOW = 0.14;
/** The folds of the crumpled sheet move its points this far (m). */
const FOLD = 0.035;
/** Sheet that moves this far (m) is folded all over. */
const FOLDED = 0.3;
/** So far (m) the corner of the body comes down over a wheel that is gone. */
export const WHEEL_SAG = 0.13;

export interface Crunch {
  /** How deep (m) the car is pushed in: front left, front right, rear left, rear right. */
  readonly ends: [number, number, number, number];
  /** The left and the right side: how deep, and where along the car. */
  readonly sides: readonly [Side, Side];
  roof: number;
  /** The bonnet and the boot lid that are gone. */
  readonly lids: [boolean, boolean];
}
interface Side {
  depth: number;
  z: number;
}

/** A hit in the frame of the car: its place, the unit direction of the push, the speed in m/s. */
export interface CrunchHit {
  readonly x: number;
  readonly z: number;
  readonly dent: readonly [number, number, number];
  readonly speed: number;
}
type Size = Pick<CarShape, "length" | "width" | "height">;

export const newCrunch = (): Crunch => ({
  ends: [0, 0, 0, 0],
  sides: [
    { depth: 0, z: 0 },
    { depth: 0, z: 0 },
  ],
  roof: 0,
  lids: [false, false],
});

/** The most that the front (0) or the rear (1) goes in: the wheels stay behind the sheet. */
export function mostEnd({ length }: Size, { front, rear, wheel }: CarDesign, end: 0 | 1): number {
  return Math.min(MOST_END, length / 2 - (end === 0 ? front : -rear) - wheel);
}

const depthOf = ({ from, per }: typeof BODY, speed: number) =>
  per * Math.sqrt(Math.max(0, speed * speed - from * from));
/** The energies add up, and an energy is the square of a depth. */
const add = (before: number, more: number, most: number) =>
  Math.min(most, Math.hypot(before, more));

/** Adds one hit. It counts for the end, the side or the roof that it pushes most. */
export function hitCrunch(
  crunch: Crunch,
  shape: Size,
  design: CarDesign,
  { x, z, dent: [dx, dy, dz], speed }: CrunchHit,
): void {
  const [across, up, along] = [Math.abs(dx), Math.abs(dy), Math.abs(dz)];
  if (up > across && up > along) {
    if (dy < 0) crunch.roof = add(crunch.roof, depthOf(ROOF, speed), MOST_ROOF);
    return;
  }
  const depth = depthOf(BODY, speed);
  if (along >= across) {
    const end = dz < 0 ? 0 : 1;
    const most = mostEnd(shape, design, end);
    [1, -1].forEach((side, i) => {
      const share = 1 + (side * x) / (shape.width / 2);
      const corner = 2 * end + i;
      const more = depth * Math.min(1, Math.max(FAR_CORNER, share));
      crunch.ends[corner] = add(crunch.ends[corner] as number, more, most);
    });
    return;
  }
  const side = crunch.sides[dx < 0 ? 0 : 1];
  if (depth === 0) return;
  const old = side.depth * side.depth;
  side.z = (side.z * old + z * depth * depth) / (old + depth * depth);
  side.depth = add(side.depth, depth, MOST_SIDE);
}

const mostOf = (depths: readonly number[]) => Math.max(...depths);
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (value: number) => clamp(value) ** 2 * (3 - 2 * clamp(value));

/** What does not change along one end of the car. */
function endZone(shape: Size, design: CarDesign, end: 0 | 1) {
  const half = shape.length / 2;
  const { front, rear, arch, cowl, cowlBow, base, baseBow } = design;
  const [axle, glass, lid] =
    end === 0 ? [front, cowl, cowl + cowlBow] : [-rear, -base, -base - baseBow];
  // The cabin stays as it is, and so does the sheet behind the wheel.
  return { from: Math.min(glass, axle - arch), half, lid, ridge: RIDGE[end] };
}

/**
 * Moves the points of a car and writes into `folds` how much the sheet at each one is folded, from
 * 0 to 1. `lost` are the wheels that are gone, in the order of CarDamage.
 */
export function crunchPoints(
  points: Float32Array,
  folds: Float32Array,
  { positions, normals, pieces }: CarForm,
  shape: Size,
  design: CarDesign,
  { ends, sides, roof, lids }: Crunch,
  lost: readonly boolean[],
): void {
  const half = shape.width / 2;
  const zones = [endZone(shape, design, 0), endZone(shape, design, 1)] as const;
  const shoulder = sample(design.shoulder);
  /** How far a place goes in from the left (0) or the right side (1). */
  const sideways = (i: 0 | 1, x: number, z: number) => {
    const { depth, z: middle } = sides[i];
    const [away, out] = [(z - middle) / SIDE_REACH, (i === 0 ? x : -x) / half];
    return depth * Math.max(0, 1 - away * away) ** 2 * smooth(out);
  };
  const inwards = (x: number, z: number) => sideways(1, x, z) - sideways(0, x, z);
  const axles = [design.front, design.front, design.rear, design.rear];
  folds.fill(0);
  const whole = roof + mostOf(ends) + sides[0].depth + sides[1].depth === 0;
  if (whole && !lost.includes(true) && !lids.includes(true)) return;
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i] as number;
    if (piece === PIECE.ground || piece === PIECE.driver) continue;
    const at = 3 * i;
    if (piece >= PIECE.wheel && piece < PIECE.wheel + 4) {
      const wheel = piece - PIECE.wheel;
      const push = inwards(wheel % 2 === 0 ? half : -half, axles[wheel] as number);
      points[at] = (points[at] as number) + push;
      continue;
    }
    const [x, y, z] = [positions[at], positions[at + 1], positions[at + 2]] as [
      number,
      number,
      number,
    ];
    const end = z > 0 ? 0 : 1;
    const { from, half: tip, lid, ridge } = zones[end];
    const [ahead, across] = [Math.abs(z), clamp(0.5 + x / (2 * half))];
    // An end gets shorter, most at its tip.
    const depth = (ends[2 * end] as number) * across + (ends[2 * end + 1] as number) * (1 - across);
    const back = depth * clamp((ahead - from) / (tip - from)) ** 2;
    // The lid is too long now: it folds up like a tent, but its edges at the sides hold.
    const long = tip - lid;
    const place = (ahead - lid) / long;
    const tent = clamp(Math.min(place / ridge, (1 - place) / (1 - ridge)));
    const rise = lids[end]
      ? -HOLLOW
      : (TENT / 2) * Math.sqrt(Math.max(0, 2 * long * depth - depth * depth));
    const upward = smooth(((normals[at + 1] as number) - 0.35) / 0.45);
    let dy = rise * tent * upward * (1 - (x / half) ** 4);
    let dx = inwards(x, z);
    // The roof comes down on its pillars, and they bend out.
    const foot = shoulder(z);
    const high = clamp((y - foot) / (shape.height - 0.06 - foot));
    dy -= roof * smooth(high);
    dx += Math.sign(x) * roof * 1.4 * high * (1 - high);
    const moved = Math.min(1, Math.sqrt(dx * dx + dy * dy + back * back) / FOLDED);
    folds[i] = moved;
    const fold = FOLD * moved * uneven(x, y, z);
    for (let corner = 0; corner < 4; corner++) {
      if (!lost[corner]) continue;
      const [side, axle] = [corner % 2 === 0 ? x : -x, axles[corner] as number];
      dy -= WHEEL_SAG * clamp(0.5 + side / (2 * half)) ** 2 * clamp(0.4 + (0.6 * z) / axle) ** 2;
    }
    points[at] = (points[at] as number) + dx + fold;
    points[at + 1] = (points[at + 1] as number) + dy + fold / 2;
    points[at + 2] = (points[at + 2] as number) + (z > 0 ? -back : back) + fold;
  }
}
