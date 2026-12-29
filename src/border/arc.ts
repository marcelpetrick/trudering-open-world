// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-102: the way through the air. It is a fixed arc and not a free fall: it rises before it moves
 * on and sinks after it has slowed down, so it clears a house that stands close to one of its ends.
 * The place of the landing may still move in the air. Pure, in fixed steps of 1/60 s.
 */
import { STEP } from "../game/walker";
import type { Pose } from "./landing";

/** The owner asked for a high, funny flight: so long (s) and so far above its ends (m). */
export const FLIGHT = { seconds: 4.2, height: 30 } as const;
export const FLIGHT_STEPS = Math.round(FLIGHT.seconds / STEP);
/** Share of the mean speed that is missing at both ends and that comes on top in the middle. */
const EASE = 0.6;
/** The landing moves to a new place in steps that end so many steps before the touch. */
const SETTLES = 12;

export interface Start extends Pose {
  readonly y: number;
}

/** Something in the air: where it began, where it comes down, and the steps so far. */
export interface Throw {
  readonly from: Start;
  /** Where it comes down as it flies now; it follows `to`. */
  readonly aim: Start;
  readonly to: Start;
  readonly steps: number;
}

export interface Aloft extends Start {
  /** The height without the arc, on a straight line from the start to the landing (m). */
  readonly base: number;
  /** Speed over the ground (m/s). */
  readonly pace: number;
  /** 0 at the start, 1 at the landing. */
  readonly share: number;
}

/** The way from one heading to another, the short way round. */
export const turnTo = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Slow at both ends. */
export const smooth = (share: number) => share * share * (3 - 2 * share);

export const startThrow = (from: Start, to: Start): Throw => ({ from, aim: to, to, steps: 0 });

/** One step on. */
export function stepThrow({ from, aim, to, steps }: Throw): Throw {
  const next = steps + 1;
  if (aim === to) return { from, aim, to, steps: next };
  const left = FLIGHT_STEPS - SETTLES - next;
  const share = left <= 1 ? 1 : 3 / (left + 2);
  const mix = (a: number, b: number) => a + (b - a) * Math.min(1, share);
  const moved = {
    ...{ x: mix(aim.x, to.x), y: mix(aim.y, to.y), z: mix(aim.z, to.z) },
    heading: aim.heading + turnTo(aim.heading, to.heading) * Math.min(1, share),
  };
  return { from, aim: share >= 1 ? to : moved, to, steps: next };
}

/** Where it is now. */
export function placeOf({ from, aim, steps }: Throw): Aloft {
  const share = Math.min(1, steps / FLIGHT_STEPS);
  const round = 2 * Math.PI * share;
  const way = share - (EASE * Math.sin(round)) / (2 * Math.PI);
  const rate = (1 - EASE * Math.cos(round)) / FLIGHT.seconds;
  const base = from.y + (aim.y - from.y) * way;
  return {
    x: from.x + (aim.x - from.x) * way,
    y: base + 4 * FLIGHT.height * share * (1 - share),
    z: from.z + (aim.z - from.z) * way,
    heading: from.heading + turnTo(from.heading, aim.heading) * smooth(share),
    base,
    pace: Math.hypot(aim.x - from.x, aim.z - from.z) * rate,
    share,
  };
}

export const isOver = ({ steps }: Throw) => steps >= FLIGHT_STEPS;
