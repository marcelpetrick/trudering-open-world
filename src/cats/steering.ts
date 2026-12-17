// SPDX-License-Identifier: GPL-3.0-or-later
import type { Collider, Point } from "../game/collision";
import { STEP } from "../game/walker";
import { CAT_RADIUS } from "./model";

/** Run one steering step for each 60 Hz walker tick. */
export const CAT_STEP = STEP;
const MAX_SPEED = 6;
const ARRIVAL_RATE = 3;
const SIT_DISTANCE = 0.045;
// The route starts at the player, who can stand closer to a wall than a cat.
const ROUTE_RADIUS = 0.18;
const SEPARATION = 0.65;
const RECOVER_DISTANCE = 15;
const STUCK_STEPS = 120;

export interface CatTarget extends Point {
  heading: number;
}

export interface CatState extends CatTarget {
  phase: number;
  sitting: boolean;
  blockedSteps: number;
}

type Side = -1 | 1;

function followSlots(player: CatTarget, side: Side): [Point, ...Point[]] {
  const sin = Math.sin(player.heading);
  const cos = Math.cos(player.heading);
  function slot(across: number, back: number): Point {
    return {
      x: player.x + across * side * cos - back * sin,
      z: player.z - across * side * sin - back * cos,
    };
  }
  // Prefer rear slots, then try beside and in front of the player.
  return [
    slot(0.9, 1.7),
    slot(0.65, 1),
    slot(0.4, 0.65),
    slot(-0.65, 1),
    slot(-0.9, 2.5),
    slot(0.9, 0),
    slot(0.9, -1.2),
  ];
}

function separated(point: Point, other: Point | undefined): boolean {
  return other === undefined || Math.hypot(point.x - other.x, point.z - other.z) >= SEPARATION;
}

function clearRoute(from: Point, to: Point, collision: Collider): boolean {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const distance = Math.hypot(dx, dz);
  const samples = Math.ceil(distance / ROUTE_RADIUS);
  // A clearance query at each midpoint covers the full segment for that sample.
  const clearance = ROUTE_RADIUS + distance / (2 * samples);
  for (let i = 0; i < samples; i++) {
    const t = (i + 0.5) / samples;
    if (collision.clearance(from.x + dx * t, from.z + dz * t, clearance) < clearance) {
      return false;
    }
  }
  return true;
}

function safeSlot(
  slots: readonly Point[],
  collision: Collider,
  other?: Point,
  from?: Point,
): Point | undefined {
  return slots.find(
    (slot) =>
      separated(slot, other) &&
      !collision.insideFootprint(slot.x, slot.z) &&
      collision.clearance(slot.x, slot.z, CAT_RADIUS) >= CAT_RADIUS &&
      (from === undefined || clearRoute(from, slot, collision)),
  );
}

export function spawnCat(
  player: CatTarget,
  side: Side,
  collision: Collider,
  other?: Point,
): CatState | undefined {
  const slot = safeSlot(followSlots(player, side), collision, other, player);
  return slot && { ...slot, heading: player.heading, phase: 0, sitting: true, blockedSteps: 0 };
}

export function stepCat(
  previous: CatState,
  player: CatTarget,
  side: Side,
  collision: Collider,
  other?: Point,
  seat?: CatTarget,
): CatState {
  if (Math.hypot(player.x - previous.x, player.z - previous.z) > RECOVER_DISTANCE) {
    return spawnCat(player, side, collision, other) ?? previous;
  }

  const slots = followSlots(player, side);
  const aim = seat ?? safeSlot(slots, collision, other) ?? slots[0];
  const dx = aim.x - previous.x;
  const dz = aim.z - previous.z;
  const distance = Math.hypot(dx, dz);
  if (distance <= SIT_DISTANCE) {
    return { ...previous, ...seat, sitting: true, blockedSteps: 0 };
  }

  const stride = Math.min(MAX_SPEED, distance * ARRIVAL_RATE) * CAT_STEP;
  const resolved = collision.resolve(
    previous.x,
    previous.z,
    previous.x + (dx / distance) * stride,
    previous.z + (dz / distance) * stride,
    CAT_RADIUS,
  );
  const resolvedDistance = Math.hypot(resolved.x - previous.x, resolved.z - previous.z);
  const point = resolvedDistance > 1e-6 && separated(resolved, other) ? resolved : previous;
  const mx = point.x - previous.x;
  const mz = point.z - previous.z;
  const moved = Math.hypot(mx, mz);
  const progress = (mx * dx + mz * dz) / distance;
  const blockedSteps = progress < 0.0005 ? previous.blockedSteps + 1 : 0;
  if (blockedSteps >= STUCK_STEPS) {
    const recovered = spawnCat(player, side, collision, other);
    if (recovered) return recovered;
  }
  return {
    ...point,
    heading: moved > 0 ? Math.atan2(mx, mz) : previous.heading,
    phase: (previous.phase + moved * 12) % (2 * Math.PI),
    sitting: false,
    blockedSteps,
  };
}
