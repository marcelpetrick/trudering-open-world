// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the cars and the people between two fixed steps. They move in steps of 1/60 s. A picture comes
 * a little after a step, so they are drawn on their way from the step before to the last one, as the
 * player is. A fast display has pictures without a step: there they go on along the same way. Pure.
 */
import type { Body } from "../cars/flight";

/** Something that moves on the ground; `phase` is that of its steps (rad). */
export interface Moving {
  x: number;
  z: number;
  heading: number;
  phase?: number;
}

/** Who is farther away than this (m) after one step was put there: they do not fly over. */
const PUT = 2;
const TURN = 2 * Math.PI;

const mix = (from: number, to: number, share: number) => from + (to - from) * share;
/** The same for two angles, the shorter way round. */
function mixAngle(from: number, to: number, share: number): number {
  const way = (to - from) % TURN;
  const short = way > Math.PI ? way - TURN : way < -Math.PI ? way + TURN : way;
  return from + short * share;
}

interface Kept extends Required<Moving> {
  step: number;
}

/** The poses of one kind of things before the last step, by their number. */
export function createBetween() {
  const kept = new Map<number, Kept>();
  let step = 0;
  return {
    /** Before each step, and then `keep` for each one that is there. */
    begin() {
      for (const [id, one] of kept) if (one.step !== step) kept.delete(id);
      step += 1;
    },
    keep(id: number, { x, z, heading, phase = 0 }: Readonly<Moving>) {
      const one = kept.get(id);
      if (!one) {
        kept.set(id, { x, z, heading, phase, step });
        return;
      }
      // Used again in each step, so that a crowd makes no garbage (REQ-073).
      one.x = x;
      one.z = z;
      one.heading = heading;
      one.phase = phase;
      one.step = step;
    },
    /**
     * Moves `now` back to where it is drawn: `share` 0 is the step before, 1 the last one. Who was not
     * there before the step, or was put somewhere else, stays.
     */
    blend(id: number, now: Moving, share: number) {
      const from = kept.get(id);
      if (share >= 1 || from?.step !== step) return;
      if (Math.hypot(now.x - from.x, now.z - from.z) > PUT) return;
      now.x = mix(from.x, now.x, share);
      now.z = mix(from.z, now.z, share);
      now.heading = mixAngle(from.heading, now.heading, share);
      if (now.phase !== undefined) now.phase = mixAngle(from.phase, now.phase, share);
    },
  };
}

type Still = Pick<Body, "x" | "y" | "z" | "qx" | "qy" | "qz" | "qw">;

/** The same for bodies that fly and turn over. */
export function createBodiesBetween() {
  let kept = new Map<number, Still>();
  return {
    /** Before each step. */
    keep(all: readonly { readonly id: number; readonly body: Body }[]) {
      kept = new Map(
        all.map(({ id, body: { x, y, z, qx, qy, qz, qw } }) => [id, { x, y, z, qx, qy, qz, qw }]),
      );
    },
    /** The body where it is drawn; the same one without a step before. */
    at(id: number, body: Body, share: number): Body {
      const from = kept.get(id);
      if (share >= 1 || !from) return body;
      const { x, y, z, qx, qy, qz, qw } = body;
      if (Math.hypot(x - from.x, y - from.y, z - from.z) > PUT) return body;
      // Two quaternions with other signs are the same turn: the nearer one of them.
      const sign = qx * from.qx + qy * from.qy + qz * from.qz + qw * from.qw < 0 ? -1 : 1;
      const turn = [
        mix(from.qx * sign, qx, share),
        mix(from.qy * sign, qy, share),
        mix(from.qz * sign, qz, share),
        mix(from.qw * sign, qw, share),
      ] as const;
      const size = Math.hypot(...turn);
      return {
        ...body,
        ...{ x: mix(from.x, x, share), y: mix(from.y, y, share), z: mix(from.z, z, share) },
        ...{ qx: turn[0] / size, qy: turn[1] / size, qz: turn[2] / size, qw: turn[3] / size },
      };
    },
  };
}
