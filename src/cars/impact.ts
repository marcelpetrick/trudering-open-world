// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: the hit of a vehicle, or of another thrown car, on a traffic car. The masses, the speeds
 * at the contact and its place decide how far the car is pushed and how it turns: an impulse with a
 * little bounce along the contact normal and friction across it. No three.js.
 */
import { pointSpeed, tumble, turnBody, boost, yawInertia, type Body } from "./flight";

/** Share of the closing speed with which two bodies part: bent metal takes the rest. */
export const BOUNCE = 0.15;
/** A touch of up to this speed (m/s) does not bounce. */
export const SOFT_HIT = 1;
/**
 * A vehicle that only leans on a car closes in slower than this (m/s): it lets the car come to rest.
 * Full throttle gives more than this in each step wherever a vehicle can push a car at all.
 */
export const NUDGE = 0.02;
/** Friction between two car bodies. */
export const BODY_GRIP = 0.35;

type XZ = readonly [number, number];

/** What hits a car: where, from where, how heavy it is and how fast it moves there. */
export interface Hit {
  /** World [x, z] of the contact. */
  readonly point: XZ;
  /** Unit [x, z] from the hit car towards the hitter. */
  readonly normal: XZ;
  /** Mass of the hitter in kg. */
  readonly mass: number;
  /** Velocity of the hitter at the contact, in m/s. */
  readonly vx: number;
  readonly vz: number;
  /** The hitter when it is a sliding car itself: it is slowed and turned here. */
  readonly body?: Body;
}

export interface Struck {
  /** Closing speed along the normal in m/s, 0 when the two part. */
  readonly closing: number;
  /** The change of the velocity of the hitter, in m/s. A `body` has it already. */
  readonly kick: XZ;
}

/** How a push along (dx, dz) at the point moves a body: its arm, and the turn it gives. */
function lever(body: Body, [x, z]: XZ, dx: number, dz: number) {
  const arm = (z - body.z) * dx - (x - body.x) * dz;
  const yaw = yawInertia(body);
  return { turn: arm / yaw, yields: 1 + (arm * arm) / yaw };
}

/** Pushes the body away from the hitter and returns what the hitter gets. */
export function strikeBody(body: Body, hit: Hit): Struck {
  const { point, normal, mass, body: other } = hit;
  const [ownX, ownZ] = pointSpeed(body, ...point);
  const [slideX, slideZ] = [hit.vx - ownX, hit.vz - ownZ];
  const closing = -(slideX * normal[0] + slideZ * normal[1]);
  if (closing <= 0) return { closing: 0, kick: [0, 0] };
  if (body.resting && closing < NUDGE) {
    const stop = [closing * normal[0], closing * normal[1]] as const;
    if (other) {
      other.vx += stop[0];
      other.vz += stop[1];
    }
    return { closing, kick: stop };
  }
  const share = body.mass / mass;
  /** The impulse per unit mass of the body that changes the slip along (dx, dz) by 1 m/s. */
  const push = (dx: number, dz: number) => {
    const own = lever(body, point, dx, dz);
    const others = other ? lever(other, point, dx, dz) : { turn: 0, yields: 1 };
    return { own, others, ease: 1 / (own.yields + share * others.yields) };
  };
  // 0 - n keeps a zero positive.
  const [dx, dz] = [0 - normal[0], 0 - normal[1]];
  const [tx, tz] = [dz, 0 - dx];
  const into = push(dx, dz);
  const along = push(tx, tz);
  const j = (1 + (closing > SOFT_HIT ? BOUNCE : 0)) * closing * into.ease;
  const most = BODY_GRIP * j;
  const drag = Math.min(most, Math.max(-most, (slideX * tx + slideZ * tz) * along.ease));
  const [jx, jz] = [j * dx + drag * tx, j * dz + drag * tz];
  const kmh = closing * 3.6;
  body.vx += jx;
  body.vz += jz;
  turnBody(body, boost(kmh) * (j * into.own.turn + drag * along.own.turn));
  tumble(body, kmh, j, dx, dz);
  if (closing >= NUDGE) Object.assign(body, { resting: false, still: 0, time: 0 });
  const kick = [0 - share * jx, 0 - share * jz] as const;
  if (other) {
    other.vx += kick[0];
    other.vz += kick[1];
    turnBody(other, -share * (j * into.others.turn + drag * along.others.turn));
    Object.assign(other, { resting: false, still: 0 });
  }
  return { closing, kick };
}
