// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * How the guests of the bus move on foot (REQ-090): along a way with corners, one behind the other at
 * a door, and out of the way of everything that drives. Nothing ever touches them. They are no walkers
 * of the crowd, who keep to the paths. Pure.
 */
import { circleExits, circleOutOfBox, type Box, type Velocity } from "../cars/collision";
import { STEP } from "../game/walker";
import type { Pose } from "../npc/graph";
import type { Guest } from "../npc/simulation";
import { apart, type Spot } from "../police/footpath";

/** Lengths in metres, speeds in m/s and rad/s; first guesses for the owner to judge (A-90). */
export const MOVE = {
  walk: 1.5,
  /** They step back this fast from what comes at them. */
  dodge: 4,
  turn: 7,
  arm: 5,
  /** Two steps of a walk. */
  stride: 1.4,
  /** The radius of a body, and the room to something that comes within `ahead` seconds. */
  body: 0.3,
  room: 0.35,
  ahead: 1,
  /** Who walks to the same place stays so far behind the one before. */
  behind: 0.65,
} as const;

/** One guest as they stand or walk now; `way` has the corners that are still ahead. */
export interface Figure extends Guest {
  x: number;
  z: number;
  heading: number;
  pace: number;
  phase: number;
  arm: number;
  way: readonly Spot[];
}

export const newFigure = (id: number, look: number, { x, z, heading }: Pose): Figure => ({
  ...{ id, look, x, z, heading, pace: 0, phase: 0, arm: 0, way: [] },
});

/** The heading from one place to another; 0 faces +z. */
export const towards = (from: Spot, to: Spot) => Math.atan2(to.x - from.x, to.z - from.z);

/** One step of the turn to a heading, the short way round. */
export function turnTo(figure: Figure, heading: number): void {
  const left = Math.atan2(Math.sin(heading - figure.heading), Math.cos(heading - figure.heading));
  const most = MOVE.turn * STEP;
  figure.heading += Math.max(-most, Math.min(most, left));
}

/** One step of the right arm to this raise (rad). */
export function raiseTo(figure: Figure, arm: number): void {
  const most = MOVE.arm * STEP;
  figure.arm += Math.max(-most, Math.min(most, arm - figure.arm));
}

/** Goes to a place in this step; the legs move with the way. */
export function moveTo(figure: Figure, to: Spot): void {
  const long = apart(figure, to);
  figure.x = to.x;
  figure.z = to.z;
  figure.pace = long / STEP;
  figure.phase += (2 * Math.PI * long) / MOVE.stride;
}

/** How long the rest of the way is. */
export const wayLeft = (figure: Figure): number =>
  figure.way.reduce(
    (sum, spot, i) => sum + apart(i === 0 ? figure : (figure.way[i - 1] as Spot), spot),
    0,
  );

/** One step along the way, unless `may` forbids the next place. True while they are on it. */
export function walkOn(figure: Figure, may: (to: Spot) => boolean = () => true): boolean {
  figure.pace = 0;
  const [corner, ...rest] = figure.way;
  if (!corner) return false;
  const long = apart(figure, corner);
  const step = MOVE.walk * STEP;
  if (long > 0) turnTo(figure, towards(figure, corner));
  const share = step / long;
  const to =
    long > step + 1e-9
      ? { x: figure.x + (corner.x - figure.x) * share, z: figure.z + (corner.z - figure.z) * share }
      : corner;
  if (!may(to)) return true;
  moveTo(figure, to);
  if (to === corner) figure.way = rest;
  return true;
}

/** True when somebody of the same row is just ahead: whoever has less way left goes first. */
export function isHeld(figure: Figure, row: readonly Figure[]): boolean {
  const left = wayLeft(figure);
  return row.some((other) => {
    if (other === figure || apart(other, figure) >= MOVE.behind) return false;
    const less = left - wayLeft(other);
    return less > 0 || (less === 0 && other.id < figure.id);
  });
}

/** What a body covers in the next second, as one box. */
export function sweepOf(body: Box & Velocity): Box {
  const [sin, cos] = [Math.sin(body.heading), Math.cos(body.heading)];
  const { vx = body.speed * sin, vz = body.speed * cos } = body;
  const [dx, dz] = [vx * MOVE.ahead, vz * MOVE.ahead];
  return {
    ...{ x: body.x + dx / 2, z: body.z + dz / 2, heading: body.heading },
    halfLength: body.halfLength + Math.abs(dx * sin + dz * cos) / 2,
    halfWidth: body.halfWidth + Math.abs(dx * cos - dz * sin) / 2,
  };
}

/** The place after one step back towards `to`, faster than a walk. */
export function stepBack({ x, z }: Spot, to: Spot): Spot {
  const share = Math.min(1, (MOVE.dodge * STEP) / apart({ x, z }, to));
  return { x: x + (to.x - x) * share, z: z + (to.z - z) * share };
}

/** False when a body is too far away to matter; this takes no angles. */
export const isNear = ({ x, z }: Spot, body: Box): boolean => {
  const reach = body.halfLength + body.halfWidth + MOVE.room;
  return Math.abs(x - body.x) < reach && Math.abs(z - body.z) < reach;
};

/**
 * One step past an end of a body that presses the figure where they may not go; without a way out they
 * stay where they are.
 */
function slipOut(figure: Figure, bodies: readonly Box[], may: (to: Spot) => boolean): Spot {
  const way = bodies
    .flatMap((body) => circleExits(figure.x, figure.z, MOVE.body, body))
    .find((exit) => may(exit));
  return way ? stepBack(figure, way) : { x: figure.x, z: figure.z };
}

/**
 * Steps back from the first of these sweeps that covers the figure, and out of every body at once, but
 * not where `may` forbids it (CR-09). True when they had to move.
 */
export function dodge(
  figure: Figure,
  sweeps: readonly Box[],
  bodies: readonly Box[],
  may: (to: Spot) => boolean = () => true,
): boolean {
  let at: Spot = figure;
  for (const sweep of sweeps) {
    const out = circleOutOfBox(figure.x, figure.z, MOVE.room, sweep);
    if (!out) continue;
    at = stepBack(figure, out);
    break;
  }
  for (const body of bodies) {
    const out = circleOutOfBox(at.x, at.z, MOVE.body, body);
    // Whoever stands just beside it is out, up to the rounding.
    if (out && apart(out, at) > 1e-6) at = out;
  }
  if (at === figure) return false;
  moveTo(figure, may(at) ? at : slipOut(figure, bodies, may));
  return true;
}
