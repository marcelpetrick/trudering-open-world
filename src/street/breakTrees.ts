// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-076: what the hits have done to the trees. There is one record per tree. The grid of the
 * vehicles (breakables.ts) writes it and decides by it when the tree falls; the drawing reads it at
 * every level of detail (src/trees/wounds.ts). Every record stays until the page loads again.
 */
import { SPLINTERS_FROM, type TreeWound } from "../trees/woundMesh";
import type { PointXZ } from "./posts";

export interface TreeSite {
  readonly x: number;
  readonly z: number;
  readonly height: number;
}

/** A tree that was hit. */
export interface HurtTree extends TreeSite {
  /** Its row in the list of the trees. */
  readonly tree: number;
  /** All damage so far, from 0 to 1. At 1 it falls. */
  readonly damage: number;
  readonly wounds: readonly TreeWound[];
  /** The way it leans (x, z); the length is the angle in rad. */
  readonly lean: PointXZ;
}

/** A hit at a tree by a vehicle. */
export interface TreeHit {
  /** What this hit alone does (hitDamage in breakRules.ts). */
  readonly damage: number;
  /** Unit direction from the trunk to the vehicle. */
  readonly side: PointXZ;
  /** Unit direction in which the vehicle moves. */
  readonly travel: PointXZ;
  /** Height of the bumper above the ground (m). */
  readonly height: number;
  /** The mass of the vehicle (kg). It tells the vehicles at one trunk apart. */
  readonly mass: number;
}

/** One vehicle at one trunk. */
interface Touch {
  at: number;
  /** The hardest moment of this hit. */
  damage: number;
  /** The damage since bark flew the last time. */
  quiet: number;
}

type Open<T> = { -readonly [K in keyof T]: T[K] };
type Hurt = Omit<Open<HurtTree>, "wounds"> & { wounds: Open<TreeWound>[]; aim: PointXZ };

/** A vehicle that has touched the trunk within this time (s) is still in the same hit. */
const HIT_PAUSE = 1;
/** While a push gets stronger, bark flies again after this much more damage, not in every step. */
const NEXT_BURST = 0.15;
/** Hits up to this far apart around the trunk (rad) and in height (m) tear one wound. */
const SAME_SIDE = Math.cos((40 * Math.PI) / 180);
const SAME_HEIGHT = 0.4;
/** A trunk that splinters leans by these angles, at first and just before it falls (rad). */
const LEAST_LEAN = (1.5 * Math.PI) / 180;
const MOST_LEAN = (4 * Math.PI) / 180;
/** How fast it goes over to its lean (rad/s). */
const LEAN_RATE = (8 * Math.PI) / 180;
const TOLERANCE = 1e-9;
/** The bumper of a vehicle is at this share of its width: 0.5 m for the red car, 1 m for the tank. */
const BUMPER_SHARE = 0.277;

/** The height (m) at which a vehicle hits a tree; `above` is its height over the ground. */
export const bumperHeight = (width: number, above = 0): number => BUMPER_SHARE * width + above;

/** How far a tree leans at a damage (rad). */
function leanAt(damage: number): number {
  if (damage < SPLINTERS_FROM) return 0;
  const share = (damage - SPLINTERS_FROM) / (1 - SPLINTERS_FROM);
  return LEAST_LEAN + (MOST_LEAN - LEAST_LEAN) * share;
}

/** The middle of two values, by their weights. */
const mixed = (a: number, b: number, share: number) => a + (b - a) * share;

/** Makes the wound at this place larger, or adds one. */
function tearBark(wounds: Open<TreeWound>[], added: number, { side, height }: TreeHit) {
  const same = wounds.find(
    (wound) =>
      wound.side[0] * side[0] + wound.side[1] * side[1] >= SAME_SIDE &&
      Math.abs(wound.height - height) <= SAME_HEIGHT,
  );
  if (!same) {
    wounds.push({ side, height, damage: added });
    return;
  }
  const share = added / (same.damage + added);
  const [x, z] = [mixed(same.side[0], side[0], share), mixed(same.side[1], side[1], share)];
  const length = Math.hypot(x, z);
  same.side = [x / length, z / length];
  same.height = mixed(same.height, height, share);
  same.damage += added;
}

export function createHurtTrees(trees: readonly TreeSite[]) {
  const hurt = new Map<number, Hurt>();
  /** The last touch of each trunk by each vehicle. */
  const touches = new Map<string, Touch>();
  /** The trees on the way to their lean. */
  const leaning = new Set<Hurt>();

  return {
    /** In the order of their first hits. */
    get all(): readonly HurtTree[] {
      return [...hurt.values()];
    },
    /** True for a tree that leans, or is about to: its top is not where it was. */
    leans: (tree: number): boolean => (hurt.get(tree)?.damage ?? 0) >= SPLINTERS_FROM,
    /**
     * A contact of a vehicle with a trunk at the time `clock` (s). A contact that goes on is one
     * hit, and its hardest moment counts. Returns the tree, what was added, and the damage for which
     * bark flies now (0 for none); undefined without a mark.
     */
    hit(tree: number, hit: TreeHit, clock: number) {
      const key = `${tree}/${hit.mass}`;
      let touch = touches.get(key);
      if (!touch || clock - touch.at > HIT_PAUSE + TOLERANCE) {
        touch = { at: clock, damage: 0, quiet: 0 };
        touches.set(key, touch);
      }
      touch.at = clock;
      const added = hit.damage - touch.damage;
      if (added <= 0) return undefined;
      const first = touch.damage === 0;
      touch.damage = hit.damage;
      touch.quiet += added;
      // The first moment of a hit always shows.
      const burst = first || touch.quiet >= NEXT_BURST - TOLERANCE ? touch.quiet : 0;
      if (burst > 0) touch.quiet = 0;
      const { x, z, height } = trees[tree] as TreeSite;
      const known = hurt.get(tree);
      const one = known ?? { tree, x, z, height, damage: 0, wounds: [], lean: [0, 0], aim: [0, 0] };
      hurt.set(tree, one);
      const sum = one.damage + added;
      one.damage = sum >= 1 - TOLERANCE ? 1 : sum;
      tearBark(one.wounds, added, hit);
      const angle = leanAt(one.damage);
      one.aim = [hit.travel[0] * angle, hit.travel[1] * angle];
      // A tree that falls keeps its lean, and the fall goes on from there.
      if (one.damage === 1) leaning.delete(one);
      else if (angle > 0) leaning.add(one);
      return { tree: one as HurtTree, added, burst };
    },
    /** One fixed step. Returns the trees that have moved. */
    step(dt: number): HurtTree[] {
      const moved = [...leaning];
      for (const one of moved) {
        const [dx, dz] = [one.aim[0] - one.lean[0], one.aim[1] - one.lean[1]];
        const rest = Math.hypot(dx, dz);
        const share = Math.min(1, (LEAN_RATE * dt) / rest);
        one.lean = share < 1 ? [one.lean[0] + dx * share, one.lean[1] + dz * share] : one.aim;
        if (share === 1) leaning.delete(one);
      }
      return moved;
    },
  };
}
