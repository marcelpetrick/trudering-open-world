// SPDX-License-Identifier: GPL-3.0-or-later
/** Spawn places on lanes and walking paths, and the ring around the player they come from. */
import type { RoadGraph, WalkGraph } from "./graph";

export interface Ring {
  /** Nothing appears closer than this to the player, in m. */
  readonly min: number;
  readonly max: number;
  /** Beyond this distance an NPC is removed. */
  readonly despawn: number;
  /** How many to keep in the ring, at most. */
  readonly target: number;
}

// REQ-026: new ones appear 60 to 180 m away and out of view; beyond 200 m they go.
export const CAR_RING: Ring = { min: 60, max: 180, despawn: 200, target: 10 };
/** The most traffic cars that were measured (REQ-091): the picture has room for them. */
export const MOST_CARS = 30;
export const PEDESTRIAN_RING: Ring = { min: 60, max: 180, despawn: 200, target: 100 };

export interface Slot {
  readonly x: number;
  readonly z: number;
  /** Lane or walking edge index. */
  readonly ref: number;
  /** Distance along the lane, or from vertex a of the edge. */
  readonly at: number;
}

export interface SlotGrid<T extends Slot = Slot> {
  readonly cell: number;
  readonly cells: ReadonlyMap<string, readonly T[]>;
}

/** Slots every `spacing` metres along the approach lanes (not inside junctions). */
export function laneSlots(graph: RoadGraph, spacing = 15): Slot[] {
  const slots: Slot[] = [];
  graph.lanes.forEach((lane, ref) => {
    if (lane.junction) return;
    for (let at = 0; at < lane.length; at += spacing) {
      let k = 0;
      while (k < lane.xs.length - 2 && (lane.along[k + 1] ?? 0) < at) k++;
      const span = (lane.along[k + 1] ?? 0) - (lane.along[k] ?? 0);
      const t = span > 0 ? (at - (lane.along[k] as number)) / span : 0;
      const ax = lane.xs[k] ?? 0;
      const az = lane.zs[k] ?? 0;
      slots.push({
        x: ax + ((lane.xs[k + 1] ?? 0) - ax) * t,
        z: az + ((lane.zs[k + 1] ?? 0) - az) * t,
        ref,
        at,
      });
    }
  });
  return slots;
}

/** Slots every `spacing` metres along the walking paths, crossings left out. */
export function walkSlots(walk: WalkGraph, spacing = 8): Slot[] {
  const slots: Slot[] = [];
  walk.edges.forEach(({ a, b, crossing, length }, ref) => {
    if (crossing) return;
    const ax = walk.xs[a] ?? 0;
    const az = walk.zs[a] ?? 0;
    const dx = ((walk.xs[b] ?? 0) - ax) / length;
    const dz = ((walk.zs[b] ?? 0) - az) / length;
    for (let at = 0; at < length; at += spacing)
      slots.push({ x: ax + dx * at, z: az + dz * at, ref, at });
  });
  return slots;
}

const key = (cx: number, cz: number) => `${cx},${cz}`;

export function createSlotGrid<T extends Slot>(slots: readonly T[], cell = 50): SlotGrid<T> {
  const cells = new Map<string, T[]>();
  for (const slot of slots) {
    const name = key(Math.floor(slot.x / cell), Math.floor(slot.z / cell));
    const bucket = cells.get(name) ?? [];
    bucket.push(slot);
    cells.set(name, bucket);
  }
  return { cell, cells };
}

/** The slots between ring.min and ring.max from (x, z). */
export function slotsInRing<T extends Slot>(
  grid: SlotGrid<T>,
  x: number,
  z: number,
  ring: Ring,
): T[] {
  const found: T[] = [];
  const { cell } = grid;
  for (let cx = Math.floor((x - ring.max) / cell); cx <= Math.floor((x + ring.max) / cell); cx++) {
    for (
      let cz = Math.floor((z - ring.max) / cell);
      cz <= Math.floor((z + ring.max) / cell);
      cz++
    ) {
      for (const slot of grid.cells.get(key(cx, cz)) ?? []) {
        const distance = Math.hypot(slot.x - x, slot.z - z);
        if (distance >= ring.min && distance <= ring.max) found.push(slot);
      }
    }
  }
  return found;
}

/** The nearest of a few random candidates, so that more appear near the player. */
export function chooseSlot(
  candidates: readonly Slot[],
  x: number,
  z: number,
  pick: (count: number) => number,
  tries = 3,
): Slot | undefined {
  let best: Slot | undefined;
  let bestDistance = Infinity;
  if (candidates.length === 0) return undefined;
  for (let i = 0; i < tries; i++) {
    const slot = candidates[pick(candidates.length)] as Slot;
    const distance = Math.hypot(slot.x - x, slot.z - z);
    if (distance < bestDistance) {
      best = slot;
      bestDistance = distance;
    }
  }
  return best;
}
