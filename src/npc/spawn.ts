// SPDX-License-Identifier: GPL-3.0-or-later
/** Spawn places on lanes and walking paths, and the ring around the player they come from. */
import {
  TRAFFIC_SHARE,
  lanePose,
  trafficShares,
  type Lane,
  type RoadGraph,
  type WalkGraph,
} from "./graph";

export interface Ring {
  /** Nothing appears closer than this to the player, in m. */
  readonly min: number;
  readonly max: number;
  /** Beyond this distance an NPC is removed. */
  readonly despawn: number;
  /** How many to keep in the ring, at most. */
  readonly target: number;
  /** REQ-026: the limits along a main street on which the player is; without it the same as elsewhere. */
  readonly along?: { readonly max: number; readonly despawn: number };
}

// REQ-026: new ones appear 60 to 180 m away and out of view; beyond 200 m they go.
// A-341: along a main street on which the player is, cars appear and stay farther away. They are drawn
// up to 350 m (CAR_DRAW_DISTANCE in index.ts), so nobody sees them appear out there.
export const CAR_RING: Ring = {
  ...{ min: 60, max: 180, despawn: 200, target: 10 },
  along: { max: 390, despawn: 420 },
};
/** The most traffic cars that were measured (REQ-091): the picture has room for them. */
export const MOST_CARS = 60;
export const PEDESTRIAN_RING: Ring = { min: 60, max: 180, despawn: 200, target: 100 };

export interface Slot {
  readonly x: number;
  readonly z: number;
  /** Lane or walking edge index. */
  readonly ref: number;
  /** Distance along the lane, or from vertex a of the edge. */
  readonly at: number;
}

/** Metres of lane between two places where a car may appear. */
export const SLOT_METRES = 15;

export interface SlotGrid<T extends Slot = Slot> {
  readonly cell: number;
  readonly cells: ReadonlyMap<string, readonly T[]>;
}

/** Slots every `spacing` metres along the approach lanes (not inside junctions). */
export function laneSlots(graph: RoadGraph, spacing = SLOT_METRES): Slot[] {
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

/** A place where a car may appear, with the traffic that its street draws. */
export interface CarSlot extends Slot {
  readonly share: number;
  /** Where a car there drives to, as in Pose. */
  readonly heading: number;
}

/** REQ-026: the places on the lanes with their shares: those on main streets, and all others. */
export function trafficSlots(graph: RoadGraph): { main: CarSlot[]; side: CarSlot[] } {
  const shares = trafficShares(graph);
  const slots = laneSlots(graph).map((slot) => ({
    ...slot,
    share: shares[slot.ref] as number,
    heading: lanePose(graph.lanes[slot.ref] as Lane, slot.at).heading,
  }));
  const isMain = ({ share }: CarSlot) => share === TRAFFIC_SHARE.main;
  return { main: slots.filter(isMain), side: slots.filter((slot) => !isMain(slot)) };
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
  ring: Pick<Ring, "min" | "max">,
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

/**
 * The nearest of a few random candidates, so that more appear near the player. One with a weight of 3,
 * a whole number, comes three times as often as one with 1.
 */
export function chooseSlot<T extends Slot>(
  candidates: readonly T[],
  x: number,
  z: number,
  pick: (count: number) => number,
  tries = 3,
  weightOf: (slot: T) => number = () => 1,
): T | undefined {
  let best: T | undefined;
  let bestDistance = Infinity;
  if (candidates.length === 0) return undefined;
  let weights = 0;
  for (const slot of candidates) weights += weightOf(slot);
  for (let i = 0; i < tries; i++) {
    let left = pick(weights);
    const slot = candidates.find((one) => (left -= weightOf(one)) < 0) as T;
    const distance = Math.hypot(slot.x - x, slot.z - z);
    if (distance < bestDistance) {
      best = slot;
      bestDistance = distance;
    }
  }
  return best;
}
