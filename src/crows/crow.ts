// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: one crow: its state, its steps on the ground, and how it holds itself for the picture.
 * What it wants comes from the flock (flock.ts).
 */
import type { Rng } from "../npc/rng";
import { turnTo, type Flyer, type Spot3 } from "./flight";
import type { Spot } from "./pitches";

export type Act = "stand" | "look" | "preen" | "peck" | "walk" | "hop";

/** Where it wants to land; with a perch it sits there, else it stands in the grass. */
export interface Goal extends Spot3 {
  readonly perch?: number;
}

export interface Crow extends Flyer {
  readonly id: number;
  mode: "sit" | "ground" | "air";
  /** The place it flies to, or where it sits. */
  goal: Goal;
  /** Seconds it still circles before it goes down, its angle on the circle, and its own circle. */
  circles: number;
  angle: number;
  readonly radius: number;
  readonly lift: number;
  /** Seconds in the air. */
  aloft: number;
  act: Act;
  /** Seconds until the act ends, and since it began. */
  actLeft: number;
  acted: number;
  /** Where it walks or hops to. */
  way?: Spot | undefined;
  /** Seconds until it wants another place. */
  rest: number;
  /** Seconds until it sees the peanuts, or until the fright of a neighbour reaches it. */
  notice?: number | undefined;
  alarm?: number | undefined;
  hungry: boolean;
  /** Seconds it stays away after a fright. */
  shy: number;
  /** The peanut it wants or holds. */
  nut?: number | undefined;
  /** Seconds left of its meal. */
  meal: number;
  /** The crow it robs. */
  victim?: number | undefined;
  /** Where it stands beside the player it follows: -1 or 1. */
  side?: -1 | 1 | undefined;
  /** What the picture shows: 0 to 1 for the wings and the legs, rad for the angles. */
  spread: number;
  beat: number;
  flap: number;
  tuck: number;
  stride: number;
  hopHeight: number;
  bodyPitch: number;
  headPitch: number;
  headYaw: number;
  lookYaw: number;
}

/** Speeds on the ground (m/s). */
export const PACE = { walk: 0.55, hop: 1.9 } as const;
/** Radians of the step per metre: a step of 0.18 m, a hop of 0.45 m. */
const STRIDE = { walk: Math.PI / 0.18, hop: Math.PI / 0.45 } as const;
const HOP_HEIGHT = 0.08;
/** Wing beats per second. */
const BEATS = 4.6;
/** Where the tip of the bill is, upright and at the ground: ahead and up (m). */
const BILL = { ahead: 0.29, up: 0.31, low: 0.03 } as const;

export function newCrow(id: number, goal: Goal, rng: Rng): Crow {
  const { x, y, z } = goal;
  return {
    ...{ id, x, y, z, vx: 0, vy: 0, vz: 0 },
    ...{ heading: rng.range(-Math.PI, Math.PI), pitch: 0, roll: 0 },
    mode: goal.perch === undefined ? "ground" : "sit",
    goal,
    ...{ circles: 0, angle: 0, radius: rng.range(26, 42), lift: rng.range(13, 22), aloft: 0 },
    ...{ act: "stand", actLeft: rng.range(0, 3), acted: 0, rest: rng.range(5, 70) },
    ...{ hungry: false, shy: 0, meal: 0 },
    ...{ spread: 0, beat: 0, flap: rng.range(0, 6), tuck: 0, stride: 0, hopHeight: 0 },
    ...{ bodyPitch: 0, headPitch: 0, headYaw: 0, lookYaw: 0 },
  };
}

export function begin(crow: Crow, act: Act, seconds: number): void {
  crow.act = act;
  crow.actLeft = seconds;
  crow.acted = 0;
}

/** The tip of the bill: what it holds hangs there. */
export function billOf(crow: Crow): Spot3 {
  const low = crow.act === "peck" && crow.mode !== "air";
  return {
    x: crow.x + Math.sin(crow.heading) * BILL.ahead,
    y: crow.y + (low ? BILL.low : BILL.up),
    z: crow.z + Math.cos(crow.heading) * BILL.ahead,
  };
}

/** Metres between two places on the ground. This runs hundreds of times a step: no Math.hypot. */
export function apart(a: Spot, b: Spot): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

/** One step towards a place on the ground; true when it is there. */
export function goAlong(
  crow: Crow,
  to: Spot,
  gait: "walk" | "hop",
  others: readonly Crow[],
  groundAt: (x: number, z: number) => number,
  dt: number,
): boolean {
  const left = apart(crow, to);
  if (left < 0.06) return true;
  const turn = turnTo(crow.heading, Math.atan2(to.x - crow.x, to.z - crow.z));
  crow.heading += turn * (1 - Math.exp(-10 * dt));
  // It turns first and goes then.
  const share = Math.max(0, Math.cos(turn));
  const step = Math.min(left, PACE[gait] * share * dt);
  crow.x += Math.sin(crow.heading) * step;
  crow.z += Math.cos(crow.heading) * step;
  for (const other of others) {
    const gap = apart(crow, other);
    if (other === crow || other.mode !== "ground" || gap > 0.4 || gap === 0) continue;
    crow.x += ((crow.x - other.x) / gap) * 0.8 * dt;
    crow.z += ((crow.z - other.z) / gap) * 0.8 * dt;
  }
  crow.stride += step * STRIDE[gait];
  crow.y = groundAt(crow.x, crow.z);
  if (crow.act !== gait) begin(crow, gait, 0);
  return false;
}

/** The angles that belong to what it does: body, head up and down, head to the side. */
function attitude(crow: Crow, time: number): readonly [number, number, number] {
  const beat = Math.sin(crow.acted * 13);
  switch (crow.mode === "air" ? "fly" : crow.act) {
    case "fly":
      return [0, -crow.pitch * 0.6, 0];
    case "peck":
      return [0.85, 0.5 + 0.35 * beat, 0];
    case "preen":
      return [0.1, 0.55 + 0.15 * beat, 2.1];
    case "look":
      return [-0.08, -0.05, crow.lookYaw];
    case "walk":
      return [0.05, 0.12 * Math.sin(crow.stride * 2), 0];
    case "hop":
      return [0.18, -0.1, 0];
    case "stand":
      return [0, 0.05 * Math.sin(time * 0.7 + crow.id), crow.lookYaw * 0.4];
  }
}

/** One step of the picture: wings, legs and head move softly to where they belong. */
export function moveBody(crow: Crow, time: number, dt: number): void {
  const soft = 1 - Math.exp(-14 * dt);
  const slow = 1 - Math.exp(-7 * dt);
  const air = crow.mode === "air";
  // It beats its wings to climb, to brake before it lands and now and then; else it glides.
  const works = crow.vy > 0.4 || crow.circles <= 0 || Math.sin(time * 0.9 + crow.id * 2.4) > -0.1;
  const glides = crow.vy < -1.1 && crow.aloft > 1.5;
  crow.spread += ((air ? 1 : 0) - crow.spread) * slow;
  crow.beat += ((air ? (works && !glides ? 1 : 0.06) : 0) - crow.beat) * slow;
  crow.flap = (crow.flap + 2 * Math.PI * BEATS * dt) % (2 * Math.PI);
  crow.tuck += ((air && apart(crow, crow.goal) > 2.5 ? 1 : 0) - crow.tuck) * slow;
  crow.hopHeight =
    !air && crow.act === "hop"
      ? Math.abs(Math.sin(crow.stride)) * HOP_HEIGHT
      : crow.hopHeight * 0.8;
  if (!air) {
    crow.pitch -= crow.pitch * slow;
    crow.roll -= crow.roll * slow;
  }
  const [body, up, side] = attitude(crow, time);
  crow.bodyPitch += (body - crow.bodyPitch) * soft;
  crow.headPitch += (up - crow.headPitch) * soft;
  crow.headYaw += (side - crow.headYaw) * soft;
}
