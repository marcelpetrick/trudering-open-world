// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The way of the police car over the lane graph of the traffic (REQ-051): how far each lane is
 * from the player, by road. The car then takes the next lane with the shortest way. Pure.
 */
import { lanePose, nearestOnLane, type Lane, type Pose, type RoadGraph } from "../npc/graph";
import { createSlotGrid, laneSlots, slotsInRing, type Slot } from "../npc/spawn";

export interface LaneSpot {
  readonly lane: number;
  /** Distance along the lane. */
  readonly s: number;
}

export interface NearLane extends LaneSpot {
  /** Distance from the asked point to the lane. */
  readonly gap: number;
  readonly heading: number;
}

/** The way to a goal from every lane. */
export interface WayField {
  /** Distance by road from the start of each lane to the goal; Infinity without a way. */
  readonly cost: Float64Array;
  /** The goal's distance along each lane that passes it. */
  readonly goals: ReadonlyMap<number, number>;
}

/** A piece of the way ahead: the lane and the distance from the car to its start. */
export interface Leg {
  readonly lane: number;
  readonly start: number;
}

/** Past the goal by at most this much still counts as there. */
const PAST = 2;
/** Spacing of the places on the lanes. */
export const LANE_SPACING = 15;

/** A binary heap of numbered things (lanes, places) by cost. */
export function createQueue() {
  const items: { ref: number; cost: number }[] = [];
  const costAt = (i: number) => items[i]?.cost ?? Infinity;
  const swap = (a: number, b: number) => {
    [items[a], items[b]] = [items[b] as Item, items[a] as Item];
  };
  type Item = (typeof items)[number];
  return {
    push(ref: number, cost: number) {
      let i = items.push({ ref, cost }) - 1;
      while (i > 0 && costAt((i - 1) >> 1) > cost) {
        swap(i, (i - 1) >> 1);
        i = (i - 1) >> 1;
      }
    },
    pop(): Item | undefined {
      if (items.length < 2) return items.pop();
      swap(0, items.length - 1);
      const first = items.pop();
      let i = 0;
      for (;;) {
        const child = costAt(2 * i + 2) < costAt(2 * i + 1) ? 2 * i + 2 : 2 * i + 1;
        if (costAt(child) >= costAt(i)) return first;
        swap(i, child);
        i = child;
      }
    },
  };
}

export function createRoads(graph: RoadGraph) {
  const { lanes } = graph;
  const grid = createSlotGrid(laneSlots(graph, LANE_SPACING));
  const before: number[][] = lanes.map(() => []);
  lanes.forEach(({ next }, index) => {
    for (const target of next) before[target]?.push(index);
  });
  const laneAt = (index: number) => lanes[index] as Lane;

  /** The lane places between min and max metres from (x, z). */
  function ring(x: number, z: number, min: number, max: number): Slot[] {
    return slotsInRing(grid, x, z, { min, max, despawn: max, target: 0 });
  }

  function next(field: WayField, lane: number): number | undefined {
    let best: number | undefined;
    let cost = Infinity;
    for (const target of laneAt(lane).next) {
      const way = field.cost[target] as number;
      if (way >= cost) continue;
      best = target;
      cost = way;
    }
    return best;
  }

  return {
    ring,
    /** The lane to take after `lane`, or undefined when no way leads to the goal. */
    next,
    /** The lanes outside junctions within `reach` metres of (x, z), the closest first. */
    near(x: number, z: number, reach: number): NearLane[] {
      const found = new Set(ring(x, z, 0, reach + LANE_SPACING).map(({ ref }) => ref));
      return [...found]
        .map((index) => {
          const { s } = nearestOnLane(laneAt(index), x, z);
          const pose = lanePose(laneAt(index), s);
          const gap = Math.hypot(pose.x - x, pose.z - z);
          return { lane: index, s, gap, heading: pose.heading };
        })
        .filter(({ gap }) => gap <= reach)
        .sort((a, b) => a.gap - b.gap);
    },
    /** The way by road from every lane to the goal, which lies on the given lanes. */
    wayTo(goals: ReadonlyMap<number, number>): WayField {
      const cost = new Float64Array(lanes.length).fill(Infinity);
      const queue = createQueue();
      const reach = (lane: number, way: number) => {
        if (way >= (cost[lane] as number)) return;
        cost[lane] = way;
        queue.push(lane, way);
      };
      for (const [lane, s] of goals) reach(lane, s);
      // Each lane adds its own length, so the first way found to it is the shortest.
      for (let item = queue.pop(); item; item = queue.pop()) {
        for (const lane of before[item.ref] as number[]) {
          reach(lane, item.cost + laneAt(lane).length);
        }
      }
      return { cost, goals };
    },
    /** Every lane that a car on one of these lanes can get to, its own ones included. */
    after(start: readonly number[]): ReadonlySet<number> {
      const found = new Set(start);
      // A set also visits what is added on the way.
      for (const lane of found) for (const target of laneAt(lane).next) found.add(target);
      return found;
    },
    /** The way by road from a spot to the goal; Infinity without one. */
    distance(field: WayField, { lane, s }: LaneSpot): number {
      const goal = field.goals.get(lane);
      if (goal !== undefined && goal >= s - PAST) return Math.max(0, goal - s);
      const target = next(field, lane);
      if (target === undefined) return Infinity;
      return laneAt(lane).length - s + (field.cost[target] as number);
    },
    /** The lanes of the way within `reach` metres ahead of a spot, its own lane first. */
    legs(field: WayField, { lane, s }: LaneSpot, reach: number): Leg[] {
      const legs: Leg[] = [];
      let start = -s;
      for (let index: number | undefined = lane; index !== undefined; index = next(field, index)) {
        legs.push({ lane: index, start });
        start += laneAt(index).length;
        if (start >= reach) break;
      }
      return legs;
    },
    /** The pose `distance` metres (0 or more) ahead on the legs, at most at their end. */
    poseAt(legs: readonly Leg[], distance: number): Pose {
      const leg = legs.findLast(({ start }) => start <= distance) as Leg;
      return lanePose(laneAt(leg.lane), distance - leg.start);
    },
  };
}

export type Roads = ReturnType<typeof createRoads>;
